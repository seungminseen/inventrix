# 컴포넌트 정의 (Components)

**작성일**: 2026-08-12
**단계**: INCEPTION - Application Design
**범위**: 고수준 컴포넌트 식별과 책임. 상세 business rule은 Functional Design(CONSTRUCTION)에서 unit별로 정의.

설계 결정 근거: 계층 추출은 orders만 service로(Q1=A), 전 resource DB 접근은 repository로 추상화(Q2=A), 검증은 Zod(Q3=A), 중앙 config 모듈(Q4=A), 해싱은 bcryptjs(Q5=A), migration은 node-pg-migrate(Q6=A), frontend는 apiClient만 도입(Q7=A), 오류 형식은 `{ "error": "message" }` 유지(Q8=A).

---

## 1. Backend 컴포넌트 (`packages/api`)

### 1.1 Config (신규)
- **목적**: 모든 환경변수를 startup 시 한 번 읽어 검증하고 typed config 객체로 노출.
- **책임**:
  - 필수 환경변수(`JWT_SECRET`, `DATABASE_*` 등) 부재 시 명확한 오류로 프로세스 종료 (FR-32, NFR-SEC-1)
  - 로컬은 `dotenv`로 `.env` 로드, 배포는 주입된 환경변수 사용 (FR-31)
  - `PORT`, `ALLOWED_ORIGINS`, `S3_BUCKET_NAME`, `S3_REGION`, `CLOUDFRONT_URL` 등 기본값·형식 정규화
- **인터페이스**: `config` 단일 객체 (읽기 전용). 다른 모든 모듈은 `process.env`를 직접 읽지 않고 이 객체를 참조.

### 1.2 Database (수정: `db.ts` 재작성)
- **목적**: `pg` connection Pool 소유와 transaction 헬퍼 제공.
- **책임**:
  - `config`로부터 연결 정보를 받아 Pool 생성 (FR-5, FR-7)
  - 파라미터 바인딩 query 실행 위임
  - transaction 실행 헬퍼 제공 (FR-13)
  - test용 connection 주입 지점 제공 (NFR-TEST-2)
- **인터페이스**: `query`, `getClient`, `withTransaction`. import-time side effect(파일 자동 open) 제거.

### 1.3 Repositories (신규, resource별)
- **목적**: 모든 SQL을 소유하는 데이터 접근 계층. 테스트 시 mock 대상 (Q2=A).
- **구성**: `UserRepository`, `ProductRepository`, `OrderRepository`, `AnalyticsRepository`
- **책임**:
  - resource별 CRUD와 집계 query 캡슐화
  - `ProductRepository`는 soft delete 반영 조회 (FR-8d, D-5)
  - `OrderRepository`는 원자적 재고 차감 query와 transaction 내 주문/항목 insert 제공 (FR-13, FR-14)
  - 반환 행에 대한 타입 매핑 (`as any` 제거, TD-6 부분 해소)
- **인터페이스**: repository별 method 집합 (component-methods.md 참조).

### 1.4 OrderService (신규)
- **목적**: 주문 생성 business logic을 route handler에서 분리해 test 가능하게 함 (FR-12, Q1=A, orders 한정).
- **책임**:
  - 재고 검증·가격 계산·GST 적용·주문/항목 저장·재고 차감을 하나의 transaction으로 orchestration (FR-13, FR-14)
  - `OrderRepository`와 `ProductRepository`를 통해 DB 접근
- **인터페이스**: `createOrder(userId, items)`, `updateOrderStatus(orderId, status)` 등.
- **주석**: auth/products/analytics는 별도 service 없이 route handler가 repository를 직접 호출(Q1=A).

### 1.5 ImageGenerator Service (수정)
- **목적**: Bedrock Nova Canvas 호출 후 결과 이미지를 S3에 업로드 (FR-20).
- **책임**:
  - 프롬프트 구성, `InvokeModel` 호출
  - 생성 PNG를 `ImageStorage`를 통해 S3에 업로드하고 URL 반환 (FR-23)
- **인터페이스**: `generateProductImage(productName, description)`.

### 1.6 Middleware
- **authenticate / requireAdmin (수정)**: JWT 검증과 admin 인가. `config`의 secret 사용. async 오류 전파 대응.
- **errorHandler (신규)**: global Express error-handling middleware. 일관된 `{ "error": "message" }` 반환, production에서 stack 미노출 (FR-19, Q8=A).
- **validate (신규)**: Zod schema 기반 요청 검증 middleware. 실패 시 400과 필드 정보 (FR-16, Q3=A).
- **requestContext (신규)**: request id 부여 + 구조적 로그 컨텍스트 (FR-52).
- **asyncHandler (신규)**: async route handler의 rejection을 errorHandler로 전달하는 wrapper (FR-6, FR-19).
- **주석**: 기존 in-memory `express-rate-limit`은 제거 또는 coarse backstop으로 축소. rate limit 주체는 WAF (FR-47, D-6).

### 1.7 Routes / Controllers
- **auth**: login, register (repository + passwordHasher + token 사용)
- **products**: list/get/create/update/delete(soft)/generate-image (ProductRepository, ImageGenerator 사용)
- **orders**: list/get/create/status (OrderService, OrderRepository 사용)
- **analytics**: dashboard, inventory (AnalyticsRepository 사용)
- **health (신규)**: `/health`(liveness), `/ready`(readiness, DB ping) (FR-3, FR-4)

### 1.8 Utilities
- **passwordHasher (수정)**: bcryptjs 래퍼, 비동기 hash/compare (Q5=A, FR-2 무관)
- **token**: JWT sign/verify (`config` secret)
- **logger (신규)**: request id 포함 구조적 JSON 로깅, CloudWatch로 전송 (FR-52)
- **imageStorage (신규)**: S3 `PutObject`/URL 구성 래퍼 (`@aws-sdk/client-s3`) (FR-20, FR-21)
- **validationSchemas (신규)**: Zod schema 모음 (auth/products/orders/status)

### 1.9 Migrations & Seeds (신규)
- **migrations**: node-pg-migrate 기반 versioned migration (FR-11, Q6=A)
- **schema.sql / seed.sql**: 초기 스키마와 seed. seed는 카탈로그와 개발 계정으로 분리 (FR-8, FR-9)

---

## 2. Frontend 컴포넌트 (`packages/frontend`)

### 2.1 apiClient (신규)
- **목적**: 모든 API 호출의 단일 진입점 (FR-26, Q7=A).
- **책임**:
  - base URL을 `import.meta.env.VITE_API_URL`에서 획득 (FR-26a, FR-27)
  - `Authorization` 헤더 부착
  - `res.ok` 검사 후 오류 표면화 (FR-26b, M-4)
  - 401 처리: session 정리 + login redirect (FR-26c, M-2)
- **인터페이스**: `apiClient.get/post/put/patch/delete` 또는 resource별 메서드.
- **주석**: 도메인 타입은 frontend 로컬 유지 (Q7=A). 공유 타입 package는 도입하지 않음.

### 2.2 money 포맷 유틸 (신규)
- **목적**: 문자열 금액 필드(FR-2a)를 안전하게 표시 (FR-25).
- **책임**: string/number 모두 받아 소수점 2자리 포맷. 기존 `.toFixed(2)` 직접 호출 대체.

### 2.3 AuthContext (수정)
- **책임**: apiClient를 통해 login/register 수행, session 상태 관리. 401 처리는 apiClient와 연동.

### 2.4 Pages (수정)
- **책임**: 직접 `fetch` 대신 apiClient 사용. 금액 표시는 money 유틸 사용. 동작(BT)은 보존.

---

## 3. Infrastructure 논리 컴포넌트 (신규 `infra/`)

상세 매핑은 CONSTRUCTION의 Infrastructure Design에서. 여기서는 논리적 구성요소만 식별.

| 논리 컴포넌트 | 역할 | 관련 요구 |
|--------------|------|----------|
| Network (VPC/Subnet/NAT) | 3-tier subnet, 2 AZ | FR-34, FR-35 |
| ALB | HTTPS 종단, `/health` 기반 health check | FR-36 |
| ASG + Launch Template | private subnet 앱 인스턴스, artifact 다운로드 | FR-37, FR-46 |
| RDS PostgreSQL | Multi-AZ 데이터 저장, snapshot 보존 | FR-38, FR-50 |
| S3 (frontend/images/artifact) | 정적·이미지·배포 artifact | FR-40, FR-46 |
| CloudFront | frontend + images + `/api/*` proxy | FR-41 |
| WAF | rate-based rule | FR-47 |
| Secrets Manager | DB 자격증명·JWT secret | FR-44 |
| IAM Role/Instance Profile | 최소 권한 (Bedrock/S3/Secrets/Logs/SSM) | FR-42 |
| CloudWatch Logs/Alarms | 로그·알람 | FR-52, FR-53 |

---

## 4. 신규/수정/제거 요약

| 컴포넌트 | 상태 |
|----------|------|
| Config, Repositories, OrderService, errorHandler, validate, requestContext, asyncHandler, logger, imageStorage, validationSchemas, health, migrations, apiClient, money 유틸 | 신규 |
| db.ts, authenticate/requireAdmin, 모든 routes, imageGenerator, passwordHasher, AuthContext, pages | 수정 |
| better-sqlite3, express.static 이미지 서빙, in-memory rate limit(축소/제거), bcrypt | 제거/교체 |
