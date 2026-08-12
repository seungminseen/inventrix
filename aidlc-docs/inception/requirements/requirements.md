# 요구사항: Inventrix 확장형 아키텍처 마이그레이션

**버전**: 1.0
**작성일**: 2026-08-12
**Depth**: Comprehensive
**상태**: 사용자 승인 대기

---

## 1. Intent 분석 요약

| 항목 | 내용 |
|------|------|
| 사용자 요청 | Inventrix를 단일 EC2 + 단일 SQLite 파일 배포에서 수평 확장 가능한 AWS 아키텍처(PostgreSQL RDS Multi-AZ, ALB + Auto Scaling Group, S3 + CloudFront, CloudFormation IaC)로 마이그레이션. PO의 3개 프롬프트와 개선 방향 제안서를 반영. |
| 요청 유형 | Migration + Refactoring + Enhancement |
| 범위 추정 | System-wide: `packages/api`, `packages/frontend`, 신규 `infra/` package |
| 복잡도 추정 | Complex |
| 프로젝트 유형 | Brownfield |
| 요구사항 Depth | Comprehensive (고위험, system-wide, 기존 test coverage 0%) |

**입력 근거**: Reverse Engineering 산출물(`aidlc-docs/inception/reverse-engineering/`), PO의 3개 프롬프트(`audit.md`에 원문 기록), 개선 방향 제안서(`improvement-direction-proposal.md`), 확인 질문 11건에 대한 사용자 답변.

---

## 2. 확정된 결정 사항

아래는 확정된 사항이며 이후 요구사항의 근거가 됩니다.

| # | 결정 | 근거 |
|---|------|------|
| D-1 | test 안전망(Phase 0) 포함: 마이그레이션 전에 14개 endpoint characterization test 작성 | Q1=A |
| D-2 | 범위는 전체 6-phase 로드맵(Phase 0~6), CI pipeline과 CloudWatch 알람 포함 | Q2=B |
| D-3 | 주문 무결성(transaction + 원자적 재고 차감)을 포함하며, ASG 도입의 선행 조건으로 취급 | Q3=A |
| D-4 | 금액은 `NUMERIC(12,2)`로 저장, frontend는 문자열 타입 금액 필드를 처리하도록 수정 | Q4=A |
| D-5 | `DELETE /api/products/:id`는 soft delete(`deleted_at`)로 전환, 카탈로그 조회에서 제외 | Q5=A |
| D-6 | rate limiting은 AWS WAF rate-based rule로 엣지에서 처리 | Q6=B |
| D-7 | 커스텀 도메인 보유, ACM 인증서 2개(us-east-1은 CloudFront, ap-northeast-2는 ALB) | Q7=A |
| D-8 | 배포 artifact는 CI에서 빌드해 S3에 게시, instance는 다운로드 후 실행만 | Q8=A |
| D-9 | Security, Resiliency, Property-Based Testing AI-DLC extension은 모두 미적용 | Q9=B, Q10=B, Q11=C |
| D-10 | 리전 ap-northeast-2; TypeScript, Node.js 22, Express, React + Vite 유지 | PO 입력 |

### D-9 관련 주석

사용자는 3개의 AI-DLC extension 규칙 프레임워크를 미적용으로 선택했습니다. 이는 blocking 규칙 강제 오버헤드를 적용하지 않겠다는 의미이며, 보안·복원력 작업 자체를 제외한 것이 아닙니다. 구체적 보안·복원력 조치는 아래에서 일반 요구사항(NFR-SEC-*, NFR-REL-*)으로 그대로 포함됩니다. 대상 아키텍처(인터넷 노출, multi-AZ, multi-instance)가 이를 직접 요구하기 때문입니다. 이 긴장 관계는 `audit.md`에 기록되었으며 차단 사항이 아닌 accepted로 처리했습니다.

---

## 3. 기능 요구사항 (Functional Requirements)

### 3.1 기존 동작 보존 (14개 business transaction 전체)

**FR-1** `business-overview.md`에 문서화된 14개 business transaction(BT-01 ~ BT-14)은 마이그레이션 후에도 endpoint 경로, HTTP method, 요청 body 형식을 그대로 유지한 채 계속 동작해야 한다.

**FR-2** 응답 body 형식은 아래 4가지 불가피한 변경을 제외하고 유지한다. 이 4건은 명시적으로 accepted 처리한다.
- **FR-2a** 금액 필드(`price`, `subtotal`, `gst`, `total`, `revenue` 및 중첩된 동등 필드)가 JSON number에서 JSON string으로 변경된다. 금액을 `NUMERIC(12,2)`로 저장하고 `node-postgres`가 numeric을 문자열로 반환하기 때문이다(D-4). frontend는 이에 맞게 수정한다(FR-25).
- **FR-2b** `created_at` timestamp 문자열 형식이 `"YYYY-MM-DD HH:MM:SS"`에서 ISO 8601로 변경된다. `TIMESTAMPTZ` 직렬화 때문이다. frontend의 날짜 파싱은 이미 이 형식을 허용한다.
- **FR-2c** `DELETE /api/products/:id`가 hard delete를 하지 않고 soft delete를 수행하며 204를 반환한다(D-5). 주문 이력이 있는 상품은 보존되고 카탈로그 조회에서만 숨겨진다.
- **FR-2d** `gst`/`total` 값이 `NUMERIC` 때문에 정확한 소수점 2자리 값(예: `129.999` 대신 `130.00`)이 된다(D-4).

### 3.2 Health와 Readiness

**FR-3** `GET /health`(liveness) 추가: 프로세스가 실행 중이면 항상 200과 최소 body를 반환한다. database를 검사해서는 안 된다. ALB health check에 연결되는 endpoint다.

**FR-4** `GET /ready`(readiness) 추가: database 연결을 확인해 정상이면 200과 `{ "status": "healthy", "db": "connected" }`, 연결 불가면 503과 `{ "status": "unhealthy", "db": "disconnected" }`를 반환한다. 이 endpoint는 운영 모니터링용이며 ALB health check에는 연결하지 않는다(RDS 장애 시 연쇄 실패 방지).

> 참고: PO는 database를 검사하고 ALB를 구동하는 단일 `/health`를 요청했다. 본 요구사항은 이를 liveness와 readiness로 분리한다. PO가 의도한 DB 검사 응답은 `/ready`에 보존된다. 근거는 `improvement-direction-proposal.md` 3.4절.

### 3.3 PostgreSQL 마이그레이션

**FR-5** `better-sqlite3`를 제거한다. connection `Pool` 기반의 `pg`(node-postgres)를 사용한다.

**FR-6** 모든 database 접근(`db.ts`와 4개 router에 걸친 약 25개 쿼리 지점)을 `async`/`await`로 전환한다. 영향받는 모든 route handler는 async가 되며, rejection이 global error handler(FR-19)로 전파되도록 wrapping해야 한다.

**FR-7** DB 연결 정보는 환경변수로 받는다: `DATABASE_HOST`, `DATABASE_PORT`, `DATABASE_NAME`, `DATABASE_USER`, `DATABASE_PASSWORD`. 배포 환경에서는 자격증명을 AWS Secrets Manager에서 가져온다(NFR-SEC-3).

**FR-8** 4개 테이블(`users`, `products`, `orders`, `order_items`)에 대한 PostgreSQL DDL을 `schema.sql`로 제공하며 다음을 반영한다:
- **FR-8a** 금액 컬럼을 `NUMERIC(12,2)`로(D-4).
- **FR-8b** foreign key 강제.
- **FR-8c** `products.stock`에 `CHECK (stock >= 0)`.
- **FR-8d** soft delete용 `deleted_at TIMESTAMPTZ NULL` 컬럼을 `products`에 추가(D-5).
- **FR-8e** `orders.user_id`, `order_items.order_id`, `order_items.product_id`, `products.stock`에 index.
- **FR-8f** 기존 `role`, `status` 열거값 보존(`CHECK` 제약 또는 PostgreSQL enum type).

**FR-9** `seed.sql`을 (a) 24개 상품 카탈로그 seed와 (b) 개발용 사용자 계정 seed로 분리한다. 상품 카탈로그 seed는 모든 환경에 적용하고, 기본 사용자 계정 seed는 development에서만 적용한다(NFR-SEC-4).

**FR-10** 현재 `lastInsertRowid`에 의존하는 insert는 `INSERT ... RETURNING id`를 사용한다(3개 지점: register, 주문 생성, 주문 항목/상품 생성).

**FR-11** 최초 배포 이후 스키마 변경을 순서대로 적용할 수 있도록 versioned migration 메커니즘을 도입한다(TD-10 해소).

### 3.4 주문 무결성 (확장의 선행 조건, D-3)

**FR-12** 주문 생성 business logic을 route handler에서 test 가능한 domain function으로 추출한다(주문 경로에 대한 TD-2 해소).

**FR-13** 주문 생성(order insert, 모든 line-item insert, 모든 stock 차감)은 단일 database transaction 안에서 실행되며, 실패 시 전체가 rollback된다(H-1 해소).

**FR-14** stock 차감은 원자적으로 수행한다: `UPDATE products SET stock = stock - $1 WHERE id = $2 AND stock >= $1`. 영향받은 행 수가 0이면 재고 부족으로 주문을 거부하고 transaction을 rollback한다(H-2 해소). 이로써 정확성이 application instance 수와 무관해진다.

**FR-15** 주문 line 수량은 양의 정수여야 하며, 0 이하 수량은 거부한다(FR-17).

### 3.5 입력 검증과 오류 처리

**FR-16** body나 path parameter를 받는 모든 endpoint에 대해 route 경계에서 요청 검증을 도입하고(H-3 해소), 잘못된 입력에는 필드 단위 상세와 함께 HTTP 400을 반환한다. 최소 적용 범위:
- Auth: email 형식, 비어 있지 않은 password, register 시 name 필수.
- Products: `name`과 `price` 필수, `price`·`stock` 음수 불가.
- Orders: `items` 비어 있지 않은 배열, `quantity` 양의 정수, 유효한 `product_id`.
- 주문 상태: 허용된 status 중 하나여야 하며, 잘못된 값은 database 오류가 아니라 400을 반환.

**FR-17** 주문 상태 전이를 검증한다. 잘못된 대상 status는 400을 반환한다. (완전한 state machine은 선택 사항이며, 최소한 update 전에 enum 검사를 수행한다.)

**FR-18** 주문 취소(status를 `cancelled`로)는 문서화된 동작이다: 해당 주문을 매출에서 제외한다. 취소 시 재고를 복원할지는 Functional Design으로 미루는 open 설계 항목이며, 기본값은 현재 동작과 동일하게 복원하지 않는 것으로 하되 Functional Design에서 달리 결정할 수 있다.

**FR-19** 모든 handler(async rejection 포함)의 오류를 잡는 global Express error-handling middleware를 추가하고, 일관된 JSON 오류 형식을 반환하며, production에서 stack trace를 노출하지 않는다.

### 3.6 이미지 저장소 S3 전환

**FR-20** `services/imageGenerator.ts`가 로컬 filesystem 대신 `@aws-sdk/client-s3`로 생성 이미지를 S3에 업로드한다(M-9 해소).

**FR-21** S3 설정은 환경변수로 받는다: `S3_BUCKET_NAME`, `S3_REGION`. 선택적으로 `CLOUDFRONT_URL`을 지원한다.

**FR-22** `express.static` 이미지 서빙을 제거한다. 상품 이미지는 이미지 S3 버킷에서 CloudFront를 통해 서빙한다.

**FR-23** 이미지 URL 전략: database에는 기존 상대 경로 형식 `/images/<filename>`을 유지하고, CloudFront behavior로 `/images/*`를 이미지 버킷에 매핑한다. 이로써 기존 24개 카탈로그 행을 수정할 필요가 없고 상대 경로와 절대 URL이 섞이는 문제도 피한다(제안서 5.4절). `CLOUDFRONT_URL`은 선택 값으로 유지한다.

**FR-24** 기존 24개 seed 상품 이미지를 배포 과정에서 이미지 S3 버킷으로 이관한다.

### 3.7 Frontend

**FR-25** 모든 금액 필드를 문자열 값으로 렌더링한다(D-4, FR-2a): `AdminOrders.tsx`, `Orders.tsx`, `AdminDashboard.tsx`, `AdminInventory.tsx`의 `Number.prototype.toFixed` 호출을 문자열 안전 포맷팅으로 교체한다. frontend와 backend는 함께 배포한다(제안서 6절).

**FR-26** 모든 `fetch` 호출을 단일 `apiClient` 유틸리티로 통합한다(L-2 중복 해소). `apiClient`는:
- **FR-26a** base URL을 `import.meta.env.VITE_API_URL`에서 읽는다.
- **FR-26b** `res.ok`를 검사하고, 오류 body를 state에 쓰는 대신 오류를 표면화한다(M-4 해소).
- **FR-26c** 401 응답을 처리해 stale session을 정리하고 login으로 redirect한다(M-2 해소).

**FR-27** `.env.development`(`VITE_API_URL=http://localhost:3000/api`)와 `.env.production`(`VITE_API_URL=/api`, CloudFront가 proxy)을 제공한다.

**FR-28** `vite.config.ts`에 production build를 구성한다: code splitting, chunk 최적화, CloudFront asset 경로와 호환되는 `base` 설정.

**FR-29** `scripts/deploy-frontend.sh`를 제공한다: `pnpm build` → S3 sync → CloudFront invalidation.

### 3.8 설정

**FR-30** 모든 설정을 환경변수로 외부화한다: `JWT_SECRET`(필수, 기본값 없음), `PORT`(기본 3000), `DATABASE_*`, `S3_BUCKET_NAME`, `S3_REGION`, `CLOUDFRONT_URL`(선택), `ALLOWED_ORIGINS`.

**FR-31** 로컬 개발용으로 `dotenv`를 추가하고 backend용 `.env.example`을 제공한다.

**FR-32** startup 시 필수 환경변수 존재 여부를 검증하고, 하나라도 없으면 명확한 오류와 함께 종료한다(silent 불안전 기본값 금지). 이는 C-2를 직접 해소한다.

**FR-33** CORS 허용 origin은 `ALLOWED_ORIGINS`에서 받으며, 개발용으로 localhost를 기본값으로 한다(H-4 해소). 전면 개방된 `cors()`는 제거한다.

### 3.9 Infrastructure as Code (CloudFormation)

**FR-34** PO 아키텍처를 구현한 `infra/template.yaml`을 제공한다: VPC(10.0.0.0/16)에 2개 AZ의 public/private/DB subnet, public subnet의 ALB, private subnet의 ASG, DB subnet의 RDS PostgreSQL Multi-AZ, S3 버킷(frontend, images), CloudFront, NAT Gateway.

**FR-35** 네트워킹은 PO 명세대로: public 10.0.1.0/24, 10.0.2.0/24; private 10.0.11.0/24, 10.0.12.0/24; DB 10.0.21.0/24, 10.0.22.0/24. NAT Gateway는 1개를 사용하되 production에서는 AZ별 1개 권장을 주석으로 명시한다.

**FR-36** ALB: HTTPS(443) listener → port 3000 target group; HTTP(80) → HTTPS redirect; health check `GET /health`(FR-3), interval 30초, healthy threshold 2, unhealthy threshold 3; 인증서는 ALB 인증서 parameter에서(FR-45).

**FR-37** ASG: Amazon Linux 2023 기반 Launch Template, instance type parameter화(기본 t3.small); user data는 Node.js 22와 PM2를 설치하고 S3에서 빌드된 artifact를 다운로드(FR-46, D-8); production에서 Min 2 / Max 6 / Desired 2; CPU 60% target-tracking policy; scale-in cooldown 300초.

**FR-38** RDS: PostgreSQL 15; instance class parameter화(기본 db.t3.small); Multi-AZ는 환경별 구성 가능; 20GB gp3 스토리지 + 암호화 활성화; 자동 백업 7일 보존(production); master 자격증명은 평문 CloudFormation parameter가 아닌 Secrets Manager에서(NFR-SEC-3).

**FR-39** Security group: ALB SG는 0.0.0.0/0에서 80/443 허용; App SG는 ALB SG에서 3000만 허용; RDS SG는 App SG에서 5432만 허용.

**FR-40** S3: CloudFront OAC로만 접근 가능한 private 이미지 버킷, CloudFront OAC로만 접근 가능한 private frontend 버킷.

**FR-41** CloudFront distribution에 origin 3개: S3 frontend(default behavior), S3 images(`/images/*`), ALB(`/api/*`). `/api/*` behavior는 캐싱을 비활성화하고 `Authorization` header를 전달한다(제안서 Phase 4 주석). CloudFront 인증서는 CloudFront 인증서 parameter에서(FR-45).

**FR-42** EC2 IAM role과 instance profile을 추가해 최소 권한으로 다음에 접근하게 한다: Nova Canvas 모델에 대한 `bedrock:InvokeModel`, 이미지 버킷에 대한 `s3:PutObject`/`s3:GetObject`, 앱 secret에 대한 `secretsmanager:GetSecretValue`, CloudWatch Logs 쓰기, SSM Session Manager. 제안서 3.1절 차단 요소 해소.

**FR-43** SSH key pair 대신 SSM Session Manager로 운영 접속한다(C-1 유형 위험 해소); `KeyPairName` parameter는 제거한다. 근거는 제안서 3.5절.

**FR-44** DB 자격증명과 `JWT_SECRET`을 AWS Secrets Manager에 저장하고, application과 RDS가 Secrets Manager에서 읽는다(NFR-SEC-3).

**FR-45** Parameter: `Environment`(dev/staging/prod), `InstanceType`(기본 t3.small), `ALBCertificateArn`(ap-northeast-2), `CloudFrontCertificateArn`(us-east-1), 커스텀 도메인 연결에 필요한 도메인 parameter(D-7). PO의 단일 `ACMCertificateArn`을 2개로 분리한다(제안서 3.2절 차단 요소 해소). `DBMasterUsername`/`DBMasterPassword`는 가능하면 NoEcho 평문 parameter 대신 Secrets Manager로 처리한다.

**FR-46** 배포 artifact S3 버킷을 제공한다. CI가 빌드된 application 번들을 그곳에 게시하고, ASG instance는 이를 다운로드해 실행한다(D-8). artifact는 native compile 단계를 boot 경로에서 제외한다.

**FR-47** rate limiting을 위해 엣지(CloudFront 및/또는 ALB)에 AWS WAF rate-based rule을 연결한다(D-6). 기존 in-memory `express-rate-limit`은 제거하거나 per-instance 대략적 backstop으로 축소하고, `app.set('trust proxy', ...)`를 구성해 application이 실제 client IP를 보게 한다(M-8 해소).

**FR-48** Output: ALB DNS name, CloudFront domain name, RDS endpoint, S3 bucket name.

**FR-49** parameter 파일 `infra/parameters/dev.json`, `infra/parameters/prod.json`. `Conditions`/`Mappings`를 사용해 단일 template이 환경별 값(Multi-AZ, ASG 규모, NAT 개수, 백업 보존, deletion protection)을 지원하게 한다(제안서 8절).

**FR-50** RDS(production)에 `DeletionPolicy: Snapshot`, `UpdateReplacePolicy: Snapshot`을 설정하고 S3 데이터 버킷에 적절한 보존 정책을 두어, 스택 삭제나 교체가 주문 데이터를 조용히 파괴하지 않게 한다(제안서 8절).

### 3.10 CI와 관측성 (D-2, Phase 6)

**FR-51** test suite 실행, 두 package 빌드, lint, CloudFormation template 검증, 배포 artifact S3 게시를 수행하는 CI pipeline을 제공한다(TD-14 해소).

**FR-52** API에서 request id가 포함된 구조적 JSON 로그를 방출하고, instance role을 통해 CloudWatch Logs로 전송한다(관측성 gap 및 제안서 5.3절 해소).

**FR-53** 최소한 다음에 대한 CloudWatch 알람을 제공한다: RDS connection count, ALB 5xx rate, ASG in-service capacity, 주문 생성 실패율.

**FR-54** 코드베이스에 linter와 formatter를 도입한다(TD-11 해소).

---

## 4. 비기능 요구사항 (Non-Functional Requirements)

### 4.1 테스트 가능성 (D-1)

**NFR-TEST-1** PostgreSQL 마이그레이션 전에 14개 endpoint 전체를 characterization test로 커버하고, SQLite를 baseline으로 현재 요청/응답 동작을 포착한다.

**NFR-TEST-2** database 접근 계층을 test database 또는 주입된 connection을 허용하도록 리팩터링하여, test가 고정된 on-disk 파일에 의존하지 않게 한다(RE에서 지적한 import-time side effect 제거).

**NFR-TEST-3** 마이그레이션 후 동일 test suite가 PostgreSQL에서 통과하여, 보존 대상 계약에 대한 동작 동등성을 증명한다(accepted된 FR-2 변경은 감안).

### 4.2 보안

**NFR-SEC-1** secret이나 자격증명을 소스에 커밋하지 않는다. `JWT_SECRET`은 코드 기본값이 없고 부재 시 startup이 실패한다(FR-32, C-2 해소).

**NFR-SEC-2** application은 모든 AWS 접근에 EC2 instance role을 사용한다; 장기 access key를 user data, 환경변수, artifact에 두지 않는다(FR-42).

**NFR-SEC-3** database 자격증명과 `JWT_SECRET`을 AWS Secrets Manager에 저장하고 런타임에 조회한다(FR-44).

**NFR-SEC-4** 기본 seed admin/customer 계정은 development에서만 생성한다. production은 공개적으로 알려진 자격증명을 seed하지 않는다(C-3 해소); production 초기 admin 자격증명은 생성해 안전하게 저장하거나 first-run 흐름으로 설정한다.

**NFR-SEC-5** private subnet에는 inbound SSH가 없다; 운영 접속은 SSM Session Manager로 한다(FR-43, C-1 유형 위험 해소).

**NFR-SEC-6** S3 버킷은 private이며 CloudFront OAC로만 접근 가능하다(FR-40).

**NFR-SEC-7** rate limiting은 WAF로 엣지에서 강제되며 instance 수와 무관하게 유효하다(FR-47, M-8 해소).

**NFR-SEC-8** CORS는 구성된 origin으로 제한된다(FR-33, H-4 해소).

### 4.3 신뢰성과 가용성

**NFR-REL-1** 배포 토폴로지에 단일 장애점이 없다: RDS Multi-AZ(production), 2개 AZ에 걸친 Min 2 ASG, 2개 AZ의 ALB.

**NFR-REL-2** 여러 instance 환경의 동시성에서도 주문 무결성이 유지된다(FR-13, FR-14): oversell 없음, 부분 주문 없음.

**NFR-REL-3** RDS 장애나 failover가 전체 ASG 교체 연쇄를 유발하지 않는다(FR-3/FR-4 liveness/readiness 분리).

**NFR-REL-4** RDS 자동 백업(production 7일 보존)과 snapshot-on-delete 정책이 주문 데이터를 보호한다(FR-38, FR-50).

**NFR-REL-5** instance는 stateless다: 요청에 필수적인 상태를 로컬 디스크에 두지 않으므로 어떤 instance든 어떤 요청이든 처리할 수 있고 scale-in 시 데이터 손실이 없다(이미지는 S3, session은 stateless JWT, 데이터는 RDS).

### 4.4 성능과 확장성

**NFR-PERF-1** 시스템은 CPU 60% target tracking에 따라 2~6개 instance 사이에서 수평 확장한다(FR-37).

**NFR-PERF-2** 동기식 event-loop blocking을 줄인다: `better-sqlite3` 제거(FR-5), 그리고 password hashing이 요청 처리를 blocking하지 않도록 한다(bcrypt 관련은 가정 참조).

**NFR-PERF-3** analytics와 list 쿼리는 index로 지원되어(FR-8e) 데이터 증가 시 full table scan을 피한다.

**NFR-PERF-4** scale-out 지연은 native module을 boot 시 컴파일하는 대신 사전 빌드된 artifact를 다운로드하는 것으로 제한된다(FR-46, D-8).

### 4.5 유지보수성

**NFR-MAINT-1** infrastructure는 CloudFormation으로 완전히 기술된다; 대상 토폴로지에 대한 명령형 provisioning은 남지 않는다(TD-13 해소).

**NFR-MAINT-2** 스키마 진화는 versioned migration으로 처리한다(FR-11, TD-10 해소).

**NFR-MAINT-3** CI pipeline이 test, build, lint, template 검증으로 변경을 gate한다(FR-51, TD-14 해소).

**NFR-MAINT-4** 단일 CloudFormation template이 parameter와 condition으로 모든 환경을 지원한다(FR-49).

### 4.6 비용

**NFR-COST-1** 비-production 환경은 환경 parameter를 통해 축소된 footprint(single-AZ RDS, Min 1 ASG, single NAT)로 운영할 수 있다(FR-49, 제안서 8절).

**NFR-COST-2** S3 트래픽의 NAT 데이터 처리 비용을 줄이기 위해 S3 gateway VPC endpoint를 검토한다(제안서 Phase 4).

---

## 5. 이번 반복 범위 제외 (Out of Scope)

- TD-15 inline style / frontend design system 개편.
- TD-6 마이그레이션된 코드에서 `pg` 행 타입이 자연히 해소하는 범위를 넘어서는 `as any` 제거.
- TD-7 frontend와 backend 간 공유 타입 package (`apiClient` 작업으로 저비용이 되면 재검토 가능, 확정 아님).
- audit trail을 갖춘 완전한 주문 상태 state machine (FR-17은 enum 검증만 제공).
- 결제, cart, 상품 검색/필터 등 신규 기능 (BT 집합은 보존하되 확장하지 않음).
- 주문 취소 시 재고 복원 — Functional Design이 포함을 결정하지 않는 한 제외(FR-18).

---

## 6. 추적성: 요구사항 ↔ Reverse Engineering 발견 항목

| RE 발견 | 심각도 | 대응 |
|---------|--------|------|
| C-1 private key / SSH 노출 | Critical | FR-43, NFR-SEC-5 |
| C-2 하드코딩 JWT secret | Critical | FR-32, NFR-SEC-1, NFR-SEC-3 |
| C-3 기본 seed 자격증명 | Critical | FR-9, NFR-SEC-4 |
| H-1 비-transaction 주문 write | High | FR-13 |
| H-2 check-then-act oversell | High | FR-14 |
| H-3 입력 검증 부재 | High | FR-16, FR-17 |
| H-4 permissive CORS | High | FR-33, NFR-SEC-8 |
| H-5 foreign key 미강제 | High | FR-8b, FR-5 (PostgreSQL이 강제) |
| M-2 stale client session | Medium | FR-26c |
| M-4 frontend가 res.ok 무시 | Medium | FR-26b |
| M-5 float 금액 | Medium | FR-8a, D-4 |
| M-8 rate limiter 무력화 | Medium | FR-47, NFR-SEC-7 |
| M-9 이미지 경로 불일치 | Medium | FR-20, FR-22, FR-23 |
| M-10 health endpoint 부재 | Medium | FR-3, FR-4 |
| M-11 index 부재 | Medium | FR-8e, NFR-PERF-3 |
| L-1 blocking 동기 호출 | Low | FR-5, NFR-PERF-2 |
| L-2 도메인 타입 중복 | Low | FR-26 |
| TD-1 test 부재 | - | FR (Phase 0), NFR-TEST-* |
| TD-2 handler 내 logic | - | FR-12 (주문 경로) |
| TD-9 error middleware/logging 부재 | - | FR-19, FR-52 |
| TD-10 migration 부재 | - | FR-11 |
| TD-11 linter 부재 | - | FR-54 |
| TD-12 단일 instance persistence | - | FR-34, FR-38, NFR-REL-1 |
| TD-13 명령형 배포 | - | FR-34, NFR-MAINT-1 |
| TD-14 CI 부재 | - | FR-51 |

이번 반복에서 의도적으로 다루지 않는 항목: M-1(localStorage token 유지 — JWT 모델 불변), M-3(로드 시 user-state race — `apiClient`/context 작업 후보이나 확정 아님), M-6(상품 update가 stock 덮어씀 — Functional Design 후보), M-7(상태 state machine 부재 — Out of Scope 참조), M-12(unpaginated endpoint — 현재 규모에서 허용), L-3~L-14(경미한 항목), TD-6/TD-7/TD-15(Out of Scope 참조).

---

## 7. 가정과 리스크

**A-1** `bcrypt`는 native module로 남는다. 가정: `bcryptjs`로 교체하거나 CI 빌드 artifact로 처리하여 instance boot 경로에서 컴파일하지 않는다(D-8). Functional/NFR Design에서 확정.

**A-2** 커스텀 도메인이 있고 us-east-1과 ap-northeast-2 모두에서 ACM 인증서를 발급할 수 있다(D-7).

**A-3** Bedrock Nova Canvas 모델 접근이 ap-northeast-2에서 활성화되어 있거나, 이미지 기능이 접근 가능한 리전을 명시적으로 대상으로 한다. 현재 코드는 Bedrock client를 us-east-1로 기본 설정하며, 설계 단계에서 배포 리전과 조정한다.

**A-4** 기존 `inventrix.db`는 seed 데이터만 보유하며 데이터 마이그레이션이 필요 없다; 24개 seed 이미지만 S3로 이동하면 된다(FR-24).

**R-1** test coverage 없이 약 25개 쿼리 지점을 async로 전환하는 것이 가장 위험한 활동이다; Phase 0를 먼저 배치해 완화한다(D-1).

**R-2** FR-2a 때문에 frontend와 backend는 함께 배포해야 한다; backend만 배포하면 금액 렌더링이 깨진다(제안서 6절).

**R-3** 범위가 크다(6 phase). phase별로 각 phase가 독립 배포·되돌림 가능하도록 순차 전달한다.

---

## 8. 핵심 요구사항 요약

- 14개 business transaction을 모두 보존하고, 응답 형식 변경은 4건(FR-2)만 accepted.
- 먼저 test 안전망을 구축한 뒤 주문 무결성 수정 → PostgreSQL 마이그레이션 → 앱 무상태화 → CloudFormation 인프라 구축 → CI/관측성 순으로 진행.
- Critical 3건(C-1, C-2, C-3)과 주문 무결성 High 2건(H-1, H-2)을 모두 해소.
- PO 인프라 명세에서 빠진 차단 요소 5건을 채움: IAM instance profile, ACM 인증서 2개, artifact 전달, liveness/readiness 분리, 잔여 Critical 보안.
- AI-DLC extension은 미적용; 보안·신뢰성 작업은 일반 요구사항으로 포함.
