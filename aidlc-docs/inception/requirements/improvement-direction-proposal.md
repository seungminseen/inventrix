# 개선 방향 제안

**작성 시점**: 2026-08-12T02:45:00Z
**입력**: Reverse Engineering 분석 결과 + PO 제공 프롬프트 3종
**성격**: 제안 문서입니다. 코드 변경은 수행하지 않았습니다.

---

## 1. 결론 요약

PO 계획의 **방향과 범위는 타당합니다.** 단일 EC2 + 단일 SQLite 파일 구조는 Reverse Engineering에서 가장 심각한 구조적 부채(TD-12)로 기록했고, PostgreSQL RDS Multi-AZ + ALB + ASG + S3/CloudFront + CloudFormation 조합은 그 부채를 정확히 겨냥합니다. 환경변수 외부화, `JWT_SECRET` 기본값 제거, CORS 화이트리스트, 글로벌 에러 핸들러, health check, apiClient 통합은 각각 제가 기록한 C-2, H-4, TD-9, M-10, L-2 항목과 1:1로 대응합니다.

문제는 **순서**입니다. PO의 실행 순서는 `백엔드 → 인프라 → 프론트엔드`이고, 각 단계 안에서 "확장 가능한 구조로 바꾼다"가 목표입니다. 그런데 현재 코드에는 **단일 프로세스라서 아직 드러나지 않고 있던 데이터 무결성 결함**이 있습니다. instance를 2~6개로 늘리면 이 결함이 완화되는 것이 아니라 **증폭됩니다.**

핵심을 세 문장으로 요약하면:

1. **주문 무결성 결함(H-1, H-2)을 먼저 고치지 않고 ASG로 확장하면, 재고 초과 판매(oversell)가 "이론상 가능"에서 "일상적으로 발생"으로 바뀝니다.** 검증과 차감이 분리되어 있고 transaction도 없어서, 프로세스가 2개 이상이면 어떤 단일 프로세스 락으로도 막을 수 없습니다.
2. **PO의 CloudFormation 명세에는 IAM instance profile이 없습니다.** 그대로 만들면 앱이 Bedrock과 S3에 접근할 수 없어 배포 직후 BT-11(이미지 생성)과 이미지 서빙이 동작하지 않습니다. ACM 인증서 파라미터가 1개인 것, 배포 artifact 출처가 정의되지 않은 것도 같은 성격의 차단 요소입니다.
3. **test coverage가 0%인 상태에서 25개 쿼리 지점 전부를 동기→비동기로 바꾸는 것은 검증 수단 없는 대규모 리팩터링입니다.** 마이그레이션 전에 characterization test를 깔아두는 것이 이 계획 전체에서 가장 투자 대비 효과가 큰 단계입니다.

따라서 제안하는 것은 **계획의 축소가 아니라 재배열**입니다. `무결성 확보 → 무상태화 → 인프라 이관` 순서로 바꾸고, 누락된 5개 차단 요소를 명세에 추가하는 것입니다.

---

## 2. PO 계획과 Reverse Engineering 분석의 대응 관계

PO 계획이 이미 해결하는 항목입니다. 이 부분은 그대로 유지하는 것을 권합니다.

| PO 항목 | 대응 RE 발견 | 심각도 | 비고 |
|---------|-------------|--------|------|
| `JWT_SECRET` 필수화, 기본값 제거 | C-2 하드코딩 secret fallback | Critical | 정확한 해결. 다만 값의 출처를 Secrets Manager로 지정하는 것을 권장 (5.2절) |
| `ALLOWED_ORIGINS` 기반 CORS | H-4 모든 origin 허용 | High | 정확한 해결 |
| 글로벌 에러 핸들러 | TD-9 error handling middleware 부재 | Low~Medium | 정확한 해결. 구조적 logging은 별도 필요 (4.6절) |
| `GET /health` | M-10 health check endpoint 부재 | Medium | 필요한 항목이나 ALB 연동 방식에 위험 있음 (3.4절) |
| PostgreSQL RDS Multi-AZ | TD-12 단일 파일 persistence, 백업 없음 | High | 가장 큰 부채를 정면으로 해결 |
| 동기 → async 전환 | L-1 event loop blocking | Low | `better-sqlite3` 제거로 자연히 해결 |
| S3 이미지 저장 | M-9 image path 해석 불일치 | Medium | 로컬 filesystem 의존 제거로 해결 |
| 환경변수 외부화, `.env.example` | 설정 검증 부재 | Medium | startup 시 필수값 검증 추가를 권장 |
| CloudFormation IaC | TD-13 명령형 shell 배포 | High | 재현성·drift 탐지·롤백 확보 |
| ALB + ASG Multi-AZ | 단일 instance SPOF | High | 가용성 확보 |
| apiClient 통합 | L-2 도메인 타입 중복, M-4 응답 검사 누락 | Low~Medium | 401 처리와 `res.ok` 검사를 함께 넣을 최적의 지점 (7.5절) |
| `VITE_API_URL` 환경변수화 | 상대 경로 하드코딩 | Low | 정확한 해결 |
| S3 + CloudFront 프론트엔드 배포 | nginx 자체 서명 인증서 (L-10) | Low | 정식 인증서 경로 확보 |

**PO 계획이 다루지 않는 RE 발견 항목**: C-1, C-3, H-1, H-2, H-3, H-5, M-1, M-2, M-3, M-5, M-6, M-7, M-8, M-11, M-12, L-6, TD-1, TD-2. 이 중 무엇을 이번 범위에 넣을지가 이 문서의 3~5절과 남은 의사결정의 주제입니다.

---

## 3. 계획 실행 전에 메워야 할 차단 요소

이 5개는 "있으면 좋은 것"이 아니라, 없으면 배포가 동작하지 않거나 심각한 장애로 이어지는 항목입니다.

### 3.1 IAM instance profile 부재 (차단)

PO의 CloudFormation 명세 어디에도 EC2용 IAM role과 instance profile이 없습니다. 그런데 앱은 다음 권한이 필요합니다.

| 필요 권한 | 사용 지점 | 없으면 |
|-----------|----------|--------|
| `bedrock:InvokeModel` (`amazon.nova-canvas-v1:0`) | `services/imageGenerator.ts` | BT-11 이미지 생성이 500 반환 |
| `s3:PutObject` (이미지 버킷) | 이미지 업로드 | 생성된 이미지 저장 불가 |
| `secretsmanager:GetSecretValue` | DB 자격증명, JWT secret 조회 | 앱 부팅 실패 |
| `logs:*` (CloudWatch Logs) | 로그 전송 | instance 종료 시 로그 소실 |
| `ssm:*` (Session Manager) | 운영자 접속 | 디버깅 경로 없음 |

기존 `deploy.sh`에도 instance profile이 없었고, README는 `AWS_ACCESS_KEY_ID`/`AWS_SECRET_ACCESS_KEY`를 환경변수로 넣는 방식을 안내합니다. ASG로 가면 이 방식은 유지할 수 없습니다. **launch template에 instance profile을 반드시 포함해야 하며, 액세스 키를 user data나 환경변수에 넣는 방식은 금지해야 합니다.**

### 3.2 ACM 인증서 파라미터가 1개 (차단)

PO 명세는 `ACMCertificateArn` 파라미터 하나로 ALB와 CloudFront를 모두 처리하려 합니다. 이는 불가능합니다.

- **CloudFront**: 인증서가 **us-east-1**에 있어야 함
- **ALB (ap-northeast-2)**: 인증서가 **ap-northeast-2**에 있어야 함

파라미터를 `ALBCertificateArn`(ap-northeast-2)과 `CloudFrontCertificateArn`(us-east-1) 둘로 분리해야 합니다. 커스텀 도메인을 쓰지 않는다면 CloudFront 기본 인증서(`*.cloudfront.net`)를 사용하고 CloudFront 인증서 파라미터를 생략하는 선택도 가능합니다. 이 경우 CloudFront → ALB origin 연결에는 ALB 인증서가 유효한 도메인을 가리켜야 하므로, 도메인 보유 여부가 전제 조건이 됩니다.

### 3.3 배포 artifact 출처 미정의 (차단)

PO 명세의 user data는 "Node.js 22, pnpm, pm2 설치 + 앱 배포 스크립트"인데, **코드를 어디서 가져오는지가 정의되지 않았습니다.** 기존 `deploy.sh`는 로컬에서 `scp`로 올리는 방식인데, ASG는 scale-out 때마다 새 instance가 스스로 코드를 받아와야 하므로 이 방식이 성립하지 않습니다.

세 가지 선택지가 있고, 트레이드오프가 뚜렷합니다.

| 방식 | scale-out 소요 | 복잡도 | 비고 |
|------|---------------|--------|------|
| S3 artifact bucket에서 tarball 다운로드 후 빌드 | 느림 (수 분) | 낮음 | `bcrypt` native 컴파일 때문에 특히 느림 (4.6절) |
| 빌드 완료된 artifact를 S3에서 다운로드 (빌드는 CI에서) | 보통 (1~2분) | 중간 | **권장**. 빌드는 CI, instance는 실행만 |
| EC2 Image Builder로 AMI를 사전 baking | 빠름 (1분 이내) | 높음 | 배포마다 AMI 재생성 필요 |

CPU 60% target tracking으로 scale-out을 걸어둔 상태에서 부팅에 수 분이 걸리면, 트래픽 급증 시 새 instance가 준비되기 전에 기존 instance가 포화됩니다. 두 번째 방식을 권장합니다.

### 3.4 `/health`에 DB 검사를 넣고 ALB health check로 쓰는 구조 (연쇄 장애 위험)

PO 명세는 `/health`가 DB 연결까지 확인하고, 같은 endpoint를 ALB health check(unhealthy threshold 3)로 사용합니다. RDS에 장애가 나거나 failover가 일어나면 **모든 instance가 동시에 unhealthy가 되고, ASG가 전부 교체를 시작합니다.** 새로 뜬 instance도 DB에 붙지 못하므로 다시 unhealthy가 되어, DB 일시 장애가 애플리케이션 전면 장애로 증폭됩니다.

권장 구조는 두 endpoint 분리입니다.

- `GET /health` (liveness): 프로세스 생존만 확인, DB 검사 없음, 항상 200. **ALB health check는 이것을 사용.**
- `GET /ready` (readiness): DB 연결 확인 후 200 또는 503. 운영 모니터링과 배포 시 검증용. ALB에는 연결하지 않음.

PO가 명시한 `{ status: "healthy", db: "connected" }` 응답 형식은 `/ready`에 유지하면 의도를 살릴 수 있습니다.

### 3.5 남아 있는 Critical 보안 항목 (C-1, C-3)

PO 계획은 C-2(JWT secret)는 해결하지만 나머지 두 개는 다루지 않습니다. 인터넷 노출 Multi-AZ 환경으로 옮기는 시점에 이 두 항목은 성격이 달라집니다.

**C-3 기본 계정**: PO는 "시드 데이터(admin 계정, 샘플 상품)도 seed.sql로 분리"를 요구합니다. 현재 시드 계정은 `admin@inventrix.com` / `admin123`이고 README와 배포 로그에 공개되어 있습니다. 이걸 그대로 `seed.sql`로 옮기면 **인터넷에 노출된 환경에 공개된 자격증명의 admin 계정이 자동 생성됩니다.** 최소한 다음이 필요합니다.

- `seed.sql`을 개발용 시드와 상품 카탈로그 시드로 분리하고, 계정 시드는 dev에서만 적용
- prod에서는 최초 admin 비밀번호를 무작위 생성하여 Secrets Manager에 저장, 또는 최초 로그인 시 변경 강제

**C-1 EC2 private key**: 작업 트리에 `inventrix-key.pem`이 있습니다(내용은 읽지 않았습니다). 게다가 PO 명세는 `KeyPairName`을 파라미터로 받습니다. 그런데 **ASG instance는 private subnet에 있으므로 SSH 경로가 애초에 없습니다.** SSH를 위해 bastion을 추가하는 것보다, **key pair를 아예 쓰지 않고 SSM Session Manager로 접속하는 것**을 권합니다. 관리할 키가 없어지므로 C-1 유형의 문제가 재발하지 않고, 3.1절의 IAM role에 SSM 권한만 추가하면 됩니다. 기존 `.pem`은 대응하는 key pair가 아직 살아 있다면 폐기·회전이 필요합니다.

---

## 4. 마이그레이션 기술적 함정

SQLite → PostgreSQL 전환에서 실제로 코드를 깨뜨리는 지점들입니다. 사전에 알고 설계하면 비용이 작고, 모르고 진행하면 런타임에 하나씩 발견하게 됩니다.

### 4.1 `pg`는 `NUMERIC`을 문자열로 반환합니다 (프론트엔드 런타임 오류)

`node-postgres`는 정밀도 손실을 피하기 위해 `numeric`/`decimal` 타입을 **JavaScript string으로 반환합니다.** 금액을 `NUMERIC(12,2)`로 선언하면(M-5 해결을 위해 권장) API 응답의 `price`, `subtotal`, `gst`, `total`이 숫자가 아니라 문자열이 됩니다.

프론트엔드에는 이런 코드가 여러 곳에 있습니다.

- `AdminOrders.tsx`: `order.subtotal.toFixed(2)`, `order.gst.toFixed(2)`, `order.total.toFixed(2)`
- `Orders.tsx`: 동일한 3개 호출
- `AdminDashboard.tsx`: `analytics.summary.totalRevenue.toFixed(2)`, `order.total.toFixed(2)`, `product.revenue.toFixed(2)`
- `AdminInventory.tsx`: `item.price.toFixed(2)`

문자열에는 `.toFixed()`가 없으므로 **해당 화면 전체가 렌더링 중 오류로 죽습니다.** 대응은 세 가지이고, 선택이 필요합니다.

| 대응 | 장점 | 단점 |
|------|------|------|
| `pg.types.setTypeParser`로 numeric을 number로 파싱 | 코드 변경 최소, API 응답 형식 유지 | 부동소수점으로 되돌아가므로 M-5가 해결되지 않음 |
| 금액을 정수 minor unit(전)으로 저장하고 경계에서 변환 | 정밀도 문제 근본 해결 | 스키마·로직·표시 계층 모두 변경 |
| numeric 유지하고 프론트엔드에서 문자열 처리 | 정밀도 유지 | 프론트엔드 다수 수정, API 응답 타입이 number → string으로 변경 (PO 제약 위반) |

M-5를 이번에 해결할지 여부에 따라 갈립니다. 남은 의사결정에 포함했습니다.

### 4.2 `lastInsertRowid` → `RETURNING`

`routes/auth.ts`와 `routes/orders.ts`, `routes/products.ts`는 `result.lastInsertRowid`로 생성된 id를 얻습니다. PostgreSQL에는 이 개념이 없으므로 `INSERT ... RETURNING id`로 바꿔야 합니다. 해당 지점은 3곳입니다.

### 4.3 `timestamp` 직렬화 형식이 달라집니다 (API 응답 변경)

SQLite의 `DATETIME DEFAULT CURRENT_TIMESTAMP`는 `"2026-08-12 01:00:00"` 형태의 문자열을 반환합니다. PostgreSQL `TIMESTAMPTZ`는 `pg`가 JS `Date` 객체로 변환하고, `res.json()`은 이를 ISO 8601(`"2026-08-12T01:00:00.000Z"`)로 직렬화합니다.

프론트엔드는 `new Date(order.created_at).toLocaleDateString()`로 파싱하므로 **동작 자체는 유지됩니다.** 다만 API 응답 문자열 형식이 바뀌므로 PO의 "요청/응답 형식 변경 금지" 제약에는 위배됩니다. 6절에서 다시 다룹니다.

### 4.4 PostgreSQL은 foreign key를 실제로 강제합니다 (동작 변경)

RE 분석에서 H-5로 기록했듯, 현재 SQLite는 `PRAGMA foreign_keys`가 off라서 선언된 FK가 강제되지 않습니다. 그래서 `DELETE /api/products/:id`는 해당 상품이 `order_items`에 참조되고 있어도 **204로 성공하고, 고아 레코드를 남깁니다.**

PostgreSQL은 FK를 기본 강제하므로, 같은 요청이 **FK 위반 오류로 실패합니다.** 입력 검증과 에러 핸들링이 없는 현재 상태라면 미처리 500이 반환됩니다. 이건 마이그레이션이 만드는 회귀가 아니라, **원래 있던 버그가 드러나는 것**입니다. BT-10의 정책을 정해야 합니다.

- 주문 이력이 있는 상품은 삭제를 거부하고 409 반환
- 또는 soft delete(`deleted_at`)로 전환하고 카탈로그 조회에서 제외

두 번째가 전자상거래에서 일반적이며, 과거 주문의 상품명 조회(order detail, top products)도 계속 동작합니다.

### 4.5 쿼리 API가 전면 교체됩니다

`better-sqlite3`의 `db.prepare(sql).get()` / `.all()` / `.run(...)` 은 `pg`의 `pool.query(sql, params)` → `result.rows`로 형태가 완전히 다릅니다. 파라미터 플레이스홀더도 `?` → `$1, $2` 로 바뀝니다. **약 25개 쿼리 지점 전부가 수정 대상이고, 모두 async가 되므로 route handler 전부가 async 함수로 바뀝니다.** 이 규모의 기계적 변경을 test 없이 수행하는 것이 7절 로드맵에서 Phase 0을 앞에 두는 이유입니다.

또한 async 전환은 **오류 전파 방식을 바꿉니다.** Express 4는 async handler에서 발생한 rejection을 자동으로 error middleware로 넘기지 않습니다. `try/catch` 또는 async wrapper를 모든 handler에 적용하지 않으면, 지금은 500이라도 반환되던 상황이 **응답 없이 hang** 으로 바뀔 수 있습니다. PO가 요구한 글로벌 에러 핸들러와 함께 async wrapper를 반드시 도입해야 합니다.

### 4.6 `bcrypt`는 여전히 native module입니다 (scale-out 지연)

PO 계획은 `better-sqlite3`를 제거하지만 `bcrypt`는 남습니다. `bcrypt`는 native 모듈이므로 instance에서 `pnpm install`을 수행하면 `gcc`/`make`가 필요하고 컴파일 시간이 듭니다. 3.3절에서 CI 사전 빌드 방식을 권한 이유이며, 순수 JS 구현인 `bcryptjs`로 교체하면 native 의존을 완전히 제거할 수 있습니다(해시 성능은 다소 낮아지지만 로그인 빈도를 감안하면 실용적입니다). 함께 `hashSync`/`compareSync`를 비동기 버전으로 바꾸면 L-1도 정리됩니다.

---

## 5. 확장이 증폭시키는 기존 결함

instance가 1개일 때는 "잠재 위험"이었지만, 2~6개가 되면 성격이 바뀌는 항목들입니다.

### 5.1 재고 초과 판매 (H-2) — 가장 중요한 항목

현재 `routes/orders.ts`는 다음 순서로 동작합니다.

1. 검증 pass: 각 상품을 `SELECT` 해서 `stock >= quantity` 확인
2. 가격 계산
3. 주문 `INSERT`
4. 변경 pass: 각 항목 `INSERT` + `UPDATE products SET stock = stock - ?`

전체를 감싸는 transaction이 없고(H-1), 검증과 차감 사이에 원자적 보호 장치가 없습니다(H-2). 단일 프로세스에서도 동시 요청 시 초과 판매가 가능하지만, **ASG로 프로세스가 2~6개가 되면 애플리케이션 수준의 어떤 락도 무효가 됩니다.** 마지막 1개 남은 상품에 대해 서로 다른 instance가 처리하는 두 요청이 모두 검증을 통과하고 모두 차감하여 재고가 음수가 됩니다. `stock >= 0` check constraint도 없습니다.

해결은 어렵지 않고, DB에 맡기면 됩니다.

- 주문 생성 전체를 하나의 transaction으로 감싼다
- 차감을 `UPDATE products SET stock = stock - $1 WHERE id = $2 AND stock >= $1` 로 수행하고 **영향 행 수가 0이면 재고 부족으로 처리하고 rollback**
- `products.stock`에 `CHECK (stock >= 0)` 추가

**이 작업은 ASG 도입의 선행 조건으로 취급해야 합니다.** 확장을 먼저 하면, 확장이 버그를 실제 매출 손실로 바꿉니다.

### 5.2 rate limiter가 무력화됩니다 (M-8)

`express-rate-limit`은 기본 in-memory store를 씁니다. instance가 N개면 각자 독립 카운터를 가지므로 **auth 제한 20회/15분이 실질적으로 20×N회**가 됩니다. 동시에 ALB 뒤에서 Express가 보는 client IP는 ALB의 IP이고, `app.set('trust proxy', ...)`가 설정되어 있지 않으므로 **모든 요청이 소수의 IP로 집계됩니다.** 두 효과가 겹치면 제한이 공격자에게는 느슨하고 정상 사용자에게는 공용 버킷 형태의 서비스 거부로 작용합니다.

선택지는 두 가지입니다.

| 방식 | 장점 | 단점 |
|------|------|------|
| ElastiCache(Redis)를 공유 store로 추가 | 애플리케이션 수준 제어 유지 | 인프라 구성요소 추가, 비용 증가 |
| ALB/CloudFront 앞에 AWS WAF rate-based rule | 앱 변경 최소, 엣지에서 차단 | 세밀한 endpoint별 정책은 제한적 |

어느 쪽을 택하든 `trust proxy` 설정과 `X-Forwarded-For` 전달은 반드시 함께 해야 합니다. PO 명세에 WAF와 ElastiCache가 모두 없으므로 결정이 필요합니다.

### 5.3 로그가 사라집니다

현재 관측 수단은 nginx access log와 PM2 stdout뿐이고, 구조적 logging·request id·metric이 전무합니다(RE: 관측성 항목). **ASG에서는 instance가 scale-in으로 종료될 때 그 안의 로그가 함께 사라집니다.** 장애 원인 분석이 불가능해집니다. CloudWatch Logs agent를 launch template에 포함하고, 최소한 request id를 부여한 구조적 JSON logging을 도입해야 합니다. 3.1절 IAM role의 `logs:*` 권한이 여기에 대응합니다.

### 5.4 기존 상품 이미지 24개의 이관

`packages/api/public/images`에 시드 상품 이미지 24개가 있고, DB의 `image_url`은 `/images/laptop.png` 같은 **상대 경로**입니다. S3로 전환하면 이 파일들을 S3에 올려야 하는데, PO 계획에 이 이관 단계가 없습니다.

여기서 설계 선택 하나를 권합니다. PO는 "이미지 URL은 CloudFront URL 또는 S3 URL로 반환"이라고 했지만, **경로 형태를 `/images/<filename>`으로 그대로 유지하고 CloudFront에서 `/images/*` behavior를 이미지 버킷(OAC)으로 매핑**하면, DB의 기존 24개 행을 수정할 필요가 없고 상대 경로와 절대 URL이 섞이는 일관성 문제도 생기지 않습니다. `CLOUDFRONT_URL` 환경변수는 선택 값으로 두되, 기본 동작은 상대 경로 반환을 권합니다.

---

## 6. PO 제약 조건과의 충돌

PO는 "기존 API 인터페이스(엔드포인트, 요청/응답 형식)는 변경하지 마"를 제약으로 명시했습니다. **이 제약은 완전히 지킬 수 없습니다.** 엔드포인트 경로와 메서드는 100% 유지 가능하지만, 응답 형식에는 다음 변화가 불가피합니다.

| 변화 | 원인 | 회피 가능성 |
|------|------|------------|
| `created_at` 문자열 형식이 `"2026-08-12 01:00:00"` → ISO 8601 | PostgreSQL `TIMESTAMPTZ` + `pg` Date 변환 (4.3절) | 직렬화 시 포맷을 강제하면 유지 가능하나 권장하지 않음 |
| 금액 필드가 number → string | `NUMERIC` 사용 시 `pg` 동작 (4.1절) | type parser로 number 유지 가능, 단 M-5 미해결 |
| `DELETE /api/products/:id`가 참조된 상품에서 실패 | PostgreSQL FK 강제 (4.4절) | 회피 불가. 정책 결정 필요 |
| `gst`/`total` 값이 `129.999` → `130.00` | `REAL` → `NUMERIC` (M-5 해결 시) | M-5를 해결하지 않으면 유지되나, 오차 누적이 남음 |
| `/health` 신규 추가 | 신규 endpoint | 기존 계약에 영향 없음 |

**권고**: 제약을 "엔드포인트 경로·메서드·요청 형식은 유지하고, 응답 형식 변화는 위 4건으로 한정하며 프론트엔드를 함께 수정한다"로 명확히 완화하는 것이 좋습니다. 프론트엔드와 백엔드가 같은 저장소에 있고 같은 배포 주기를 가지므로, 계약을 인위적으로 고정하기 위해 데이터 정밀도 문제(M-5)를 미해결로 남기는 것은 좋은 거래가 아닙니다.

또한 PO는 프롬프트 1의 범위를 백엔드로 한정했지만, 4.1절 때문에 **프론트엔드 수정 없이는 프롬프트 1만 적용한 상태가 동작하지 않습니다.** 프롬프트 1과 3은 함께 배포되어야 합니다.

---

## 7. 제안하는 실행 순서

PO의 3단계를 6단계로 재배열합니다. 각 Phase는 그 자체로 배포 가능하고 되돌릴 수 있는 상태를 유지하는 것을 원칙으로 했습니다.

### Phase 0 — 안전망 확보 (선행 필수)

목적: 이후 모든 변경을 검증할 수단을 만들고, 즉시 위험한 보안 항목을 제거합니다.

- 14개 endpoint에 대한 characterization test 작성 (현재 SQLite 기준, 현재 동작을 그대로 고정)
- `JWT_SECRET` 필수화, 미설정 시 startup 실패 (C-2)
- 기본 계정 시드를 개발 전용으로 분리 (C-3)
- `inventrix-key.pem` 처리 및 대응 key pair 폐기 여부 확인 (C-1)
- test runner 도입 (Node 기본 test runner 또는 Vitest)

RE 분석에서 지적했듯 business logic이 route handler 안에 있고 `db.ts`가 import 시점에 파일을 열기 때문에, test를 붙이려면 최소한의 seam이 필요합니다. DB 경로를 주입 가능하게 만드는 정도의 작은 변경으로 시작할 수 있습니다.

**이 Phase를 건너뛰면, Phase 2의 25개 쿼리 전환이 검증 불가능한 변경이 됩니다.**

### Phase 1 — 무결성과 견고성 (SQLite 유지, test green 유지)

목적: 확장 전에 데이터 무결성 결함을 제거합니다. 아직 저장소를 바꾸지 않으므로 변경 범위가 좁고 되돌리기 쉽습니다.

- 주문 생성 로직을 route handler에서 domain 계층으로 추출 (TD-2)
- 주문 생성 전체를 transaction으로 감싸기 (H-1)
- 원자적 재고 차감으로 전환 (H-2)
- 전 endpoint 입력 검증 도입 (H-3, Zod 등)
- 글로벌 에러 핸들러 + async wrapper (TD-9, 4.5절)
- 구조적 logging + request id (5.3절)

### Phase 2 — PostgreSQL 이관

목적: 저장소 교체. Phase 1에서 만든 test가 동등성을 증명합니다.

- `pg` Pool 기반 `db.ts` 재작성, 전 쿼리 async 전환 (4.5절)
- `schema.sql`: `NUMERIC(12,2)` 금액, FK, `CHECK (stock >= 0)`, 인덱스 4종 추가 (M-5, M-11)
- 4.1~4.4절 함정 대응 결정 사항 반영
- versioned migration 도구 도입 (TD-10) — 이후 스키마 변경을 위해 필요
- `seed.sql`을 카탈로그 시드와 개발 계정 시드로 분리

인덱스는 `orders.user_id`, `order_items.order_id`, `order_items.product_id`, `products.stock`이 대상입니다.

### Phase 3 — 무상태화

목적: instance가 여러 개여도 안전한 상태로 만듭니다. **ASG 도입의 선행 조건입니다.**

- 이미지 저장을 S3로 전환, 기존 24개 이미지 이관 (5.4절)
- `express.static` 제거, `/images/*`를 CloudFront behavior로 이전
- `/health`(liveness)와 `/ready`(readiness) 분리 (3.4절)
- `trust proxy` 설정 + rate limit 공유 store 또는 WAF 결정 (5.2절)
- 환경변수 외부화 완료, `.env.example`, startup 시 필수값 검증

### Phase 4 — 인프라 (CloudFormation)

목적: PO 프롬프트 2를 차단 요소를 보완한 형태로 구현합니다.

- PO 명세의 VPC/서브넷/ALB/ASG/RDS/S3/CloudFront/NAT 구성 그대로 채택
- **추가**: EC2 IAM role + instance profile (3.1절)
- **수정**: ACM 인증서 파라미터 2개로 분리 (3.2절)
- **추가**: 배포 artifact 버킷 및 부팅 시 다운로드 방식 (3.3절)
- **수정**: `KeyPairName` 제거, SSM Session Manager로 대체 (3.5절)
- **수정**: DB 자격증명과 JWT secret을 Secrets Manager로 이동, CFN 파라미터 평문 전달 회피
- **추가**: S3 gateway VPC endpoint (NAT 비용 절감), CloudWatch Logs 구성
- **주의**: CloudFront의 `/api/*` behavior는 캐싱 비활성화 + `Authorization` 헤더 전달 필수

### Phase 5 — 프론트엔드

목적: PO 프롬프트 3 + 응답 처리 개선.

- `apiClient` 유틸리티로 통합, `VITE_API_URL` 환경변수화
- **추가**: `apiClient`에 `res.ok` 검사(M-4)와 401 처리(M-2) 통합. 통합 지점이 하나이므로 지금이 가장 저렴한 시점입니다.
- 4.1절 결정에 따른 금액 필드 처리
- 빌드 최적화, `scripts/deploy-frontend.sh`

### Phase 6 — CI 및 관측성 (권장)

- test + build + CFN lint를 수행하는 CI pipeline (TD-14)
- linter/formatter 도입 (TD-11)
- CloudWatch 대시보드 및 알람 (RDS 연결 수, ALB 5xx, ASG 용량, 주문 실패율)

### PO 순서와의 대응

| PO 단계 | 제안 Phase |
|---------|-----------|
| 프롬프트 1 (백엔드) | Phase 2 + Phase 3 (단, Phase 0·1이 선행) |
| 프롬프트 2 (인프라) | Phase 4 (차단 요소 5건 보완) |
| 프롬프트 3 (프론트엔드) | Phase 5 (Phase 2와 함께 배포 필수) |
| — | Phase 0, 1, 6 신규 추가 |

---

## 8. 환경별 구성과 비용에 대한 권고

PO 명세는 `Environment` 파라미터와 `dev.json` / `prod.json`을 두면서도, RDS Multi-AZ와 ASG Min 2를 고정값으로 기술했습니다. dev 환경까지 Multi-AZ RDS + NAT Gateway + ALB + instance 2대를 상시 유지하면 비용이 목적에 비해 큽니다.

파라미터화를 권하는 항목입니다.

| 항목 | dev 권고 | prod 권고 |
|------|---------|----------|
| RDS Multi-AZ | false | true |
| RDS 인스턴스 | db.t3.micro | db.t3.small 이상 |
| ASG Min / Desired | 1 / 1 | 2 / 2 |
| NAT Gateway | 1개 | AZ별 1개 (PO도 주석으로 언급) |
| 백업 보존 | 1일 | 7일 이상 |
| Deletion protection | false | true |

`Environment` 파라미터와 CloudFormation `Conditions`/`Mappings`를 조합하면 단일 템플릿으로 처리할 수 있습니다.

또한 PO 명세에 없지만 검토를 권하는 항목입니다. RDS `DeletionPolicy`와 `UpdateReplacePolicy`를 prod에서 `Snapshot`으로 지정하지 않으면, 스택 삭제나 교체 시 **주문 데이터가 소실됩니다.** S3 버킷도 동일합니다.

PostgreSQL 버전은 15로 지정되어 있는데, 신규 구축이라면 더 상위 버전을 검토할 여지가 있습니다. 다만 15도 지원 범위 내이므로 필수 변경 사항은 아닙니다.

---

## 9. 남은 의사결정

아래 항목은 제가 임의로 정하면 안 되는 트레이드오프입니다. `requirement-verification-questions.md`로 옮겼습니다.

1. Phase 0(test 안전망)을 포함할지, 아니면 검증 없이 진행할지
2. 금액 정밀도(M-5)를 이번에 해결할지 — 4.1절의 세 선택지
3. `DELETE /api/products/:id` 정책 — 거부 / soft delete (4.4절)
4. rate limit 대응 — ElastiCache / WAF / 현행 유지 (5.2절)
5. 도메인 및 인증서 보유 여부 (3.2절)
6. 배포 artifact 전달 방식 (3.3절)
7. Extension 3종 적용 여부 (Security / Resiliency / PBT)
8. 이번 범위에 포함할 Phase의 경계

---

## 10. 참고: 이번 계획이 해소하는 Technical Debt

| TD | 항목 | 해소 Phase |
|----|------|-----------|
| TD-1 | 테스트 부재 | Phase 0 |
| TD-2 | route handler 내 business logic | Phase 1 (주문 영역), 이후 점진 |
| TD-3 | 비원자적 주문 write | Phase 1 |
| TD-4 | 입력 검증 부재 | Phase 1 |
| TD-5 | 소스 내 secret, 기본 계정 | Phase 0 + Phase 4 (Secrets Manager) |
| TD-8 | 금액 부동소수점 | Phase 2 (의사결정 2에 따름) |
| TD-9 | error handling, logging 부재 | Phase 1 |
| TD-10 | migration 도구 부재 | Phase 2 |
| TD-11 | linter/formatter 부재 | Phase 6 |
| TD-12 | 단일 instance·단일 파일 persistence | Phase 2 + Phase 4 |
| TD-13 | 명령형 shell 배포 | Phase 4 |
| TD-14 | CI 부재 | Phase 6 |

미해소로 남는 항목: TD-6(쿼리 결과 `as any`) — Phase 2에서 `pg` 전환 시 행 타입을 선언하면 함께 정리할 수 있습니다. TD-7(공유 타입 부재) — Phase 5의 `apiClient`를 공유 타입 패키지와 함께 만들면 해결 가능하나, 범위 확대 여부는 의사결정 8에 포함됩니다. TD-15(inline style) — 이번 계획과 무관하며 별도 과제로 남깁니다.
