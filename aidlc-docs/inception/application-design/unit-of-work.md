# Unit of Work 정의

**작성일**: 2026-08-12
**단계**: INCEPTION - Units Generation
**분해 축**: 계층별 3-Unit (사용자 지시). 병렬 작업, 코드 오버랩 0 지향, 무충돌 merge.

---

## Unit 개요

| Unit | 이름 | 담당자(예시) | 소유 범위 | 배포 산출물 |
|------|------|-------------|-----------|-------------|
| Unit 1 | Frontend | 개발자 A | `packages/frontend/**` | S3 정적 번들 |
| Unit 2 | 인프라 (Infrastructure) | 개발자 B | `infra/**`, CI, 배포/업로드 스크립트 | CloudFormation stack |
| Unit 3 | Backend | 개발자 C | `packages/api/**`, DB 스키마/seed/migration | 앱 artifact (ASG 실행) |

세 Unit은 **file 소유권이 겹치지 않으며**, 맞물리는 지점은 **Interface Contract 3종**(`unit-of-work-dependency.md`)으로 사전 고정합니다.

---

## Unit 1 — Frontend

### 목적
React SPA를 확장형 아키텍처에 맞게 정리하고 S3+CloudFront 배포를 준비.

### 책임 (요구사항)
- FR-25 금액 문자열 안전 표시 (`formatMoney`) — 4개 화면의 `.toFixed(2)` 교체
- FR-26 `apiClient` 통합 (base URL 환경변수, `res.ok` 검사, 401 처리)
- FR-27 `.env.development` / `.env.production`
- FR-28 `vite.config.ts` production build 최적화 (code splitting, base)
- FR-29 `scripts/deploy-frontend.sh` (build → S3 sync → CloudFront invalidation)

### 소유 파일
- `packages/frontend/src/**` (apiClient, formatMoney, pages, AuthContext, Layout)
- `packages/frontend/vite.config.ts`
- `packages/frontend/package.json`
- `packages/frontend/.env.development`, `packages/frontend/.env.production`
- `packages/frontend/scripts/deploy-frontend.sh` (frontend 전용)

### 의존
- **IC-1** API 응답 계약 (금액 string, `created_at` ISO, `{error}` 형식)을 **소비**
- **IC-3** `/api`·`/images` 경로 규칙을 **소비** (`VITE_API_URL=/api`)

### 다른 Unit 파일 편집 금지
- `packages/api/**`, `infra/**` 를 편집하지 않음

---

## Unit 2 — 인프라 (Infrastructure)

### 목적
CloudFormation IaC로 확장형 토폴로지를 정의하고 CI·배포 파이프라인을 구축.

### 책임 (요구사항)
- FR-34~41 VPC/subnet/ALB/ASG/RDS/S3/CloudFront/NAT/SG
- FR-42 EC2 IAM role + instance profile (Bedrock/S3/Secrets/Logs/SSM 최소 권한)
- FR-43 SSM Session Manager (KeyPair 제거)
- FR-44 Secrets Manager (DB 자격증명, JWT secret)
- FR-45 parameter (2개 인증서 등), FR-46 artifact 버킷, FR-47 WAF, FR-48 outputs
- FR-49 환경별 parameter/Conditions, FR-50 snapshot 보존 정책
- FR-51 CI pipeline (test/build/lint/cfn 검증/artifact 게시)
- FR-53 CloudWatch 알람
- FR-24 24개 seed 이미지의 S3 업로드 (배포 스크립트)

### 소유 파일
- `infra/template.yaml`
- `infra/parameters/dev.json`, `infra/parameters/prod.json`
- `infra/scripts/**` (artifact 빌드·업로드, 이미지 S3 업로드)
- `.github/workflows/ci.yml` 등 신규 CI 파일 (기존 `sync-aidlc-rules.yml` 미변경)

### 의존
- **IC-2** 환경변수 계약을 **제공** (앱이 필요로 하는 env를 Secrets Manager/launch template로 주입)
- **IC-3** `/api/*`·`/images/*` CloudFront behavior를 **정의**
- Backend의 `/health`·`/ready` 존재를 전제 (ALB health check) — IC-1에 포함

### 다른 Unit 파일 편집 금지
- `packages/api/**`, `packages/frontend/**` 소스를 편집하지 않음 (읽기만: 이미지 업로드 시 `packages/api/public/images` 읽기)

---

## Unit 3 — Backend

### 목적
Express API를 PostgreSQL 기반 stateless 서비스로 재구성하고 주문 무결성·검증·오류처리·테스트를 확보.

### 책임 (요구사항)
- FR-1~2 기존 14개 transaction 보존 (응답 변경 4건은 IC-1로 명시)
- FR-3~4 `/health`·`/ready`
- FR-5~11 PostgreSQL 전환 (pg, schema.sql, seed.sql, migration, RETURNING, index)
- FR-12~15 주문 무결성 (domain 추출, transaction, 원자적 재고 차감)
- FR-16~19 입력 검증(Zod)·오류 처리(errorHandler/asyncHandler)
- FR-20~23 S3 이미지 업로드 코드 (imageStorage)
- FR-30~33 config 외부화·startup 검증·CORS
- FR-52 구조적 logging
- NFR-TEST-1~3 characterization + unit test (Phase 0 선행)
- 보안: C-1(SSM 전제)·C-2(JWT 필수화)·C-3(계정 seed 분리)

### 소유 파일
- `packages/api/src/**` (config, db, repositories, services, middleware, routes, utils, health)
- `packages/api/schema.sql`, `packages/api/seed.sql`
- `packages/api/migrations/**`
- `packages/api/package.json`
- `packages/api/.env.example`
- `packages/api/test/**` (또는 `src/**/*.test.ts`)
- `packages/api/public/images/**` (기존 파일 유지; 인프라가 업로드용으로 읽음)

### 의존
- **IC-1** API 응답 계약을 **구현** (금액 string, `created_at` ISO, `{error}`, `/health`·`/ready`)
- **IC-2** 환경변수 계약을 **소비** (config가 읽는 env 이름 고정)
- **IC-3** 이미지 URL을 `/images/<key>` 형식으로 **생산**

### 다른 Unit 파일 편집 금지
- `packages/frontend/**`, `infra/**` 를 편집하지 않음

---

## Unit 실행 순서 (인프라 우선 — 2026-08-12 업데이트)

**사용자 지시**: 인프라를 먼저 구현·배포·실행한 뒤, Frontend와 Backend를 병렬로 구현하고, 다시 인프라와 합쳐 실행한다.

1. **인프라 Unit 단독 선행**: CloudFormation 구현 → 배포 → health stub(`infra/bootstrap/**`)로 토폴로지 독립 검증 → Outputs(RDS endpoint, S3 이름, CloudFront domain 등) 확보.
2. **Frontend + Backend 병렬 개발**: 1에서 확정된 실제 인프라와 IC-2/IC-3 실물 값을 대상으로 병렬 진행.
3. **인프라와 합쳐 실행**: Backend 실제 artifact가 health stub를 교체(+migration 실행), Frontend 번들 배포. 3-Unit 통합 e2e.

상세 순서·checkpoint·health stub 처리는 `unit-of-work-dependency.md` 5절 참조.

## 내부 작업 순서 (Backend Unit 내부)

Backend가 가장 크므로 내부적으로 이전 로드맵 순서를 유지 (Unit 내부 순서일 뿐, Frontend와 병렬):
1. Phase 0 test 안전망 + 보안 즉시 조치 (JWT 필수화, 계정 seed 분리)
2. Phase 1 주문 무결성 (transaction, 원자적 재고) — SQLite 유지 상태에서
3. Phase 2 PostgreSQL 이관 (pg, schema, migration) — 인프라 선행으로 확보된 실제 RDS 대상 검증 가능
4. Phase 3(앱) S3 이미지 업로드, health/ready, config, CORS — 실제 S3·Secrets 대상

---

## 공유 파일 처리 (충돌 방지)

| 파일 | 처리 |
|------|------|
| `packages/api/package.json` | Backend 소유 |
| `packages/frontend/package.json` | Frontend 소유 |
| root `package.json` | 변경 불필요 (scripts 유지). 필요 시 인프라 Unit이 조정 |
| root `pnpm-workspace.yaml` | 변경 불필요 (infra는 pnpm package 아님) |
| root `pnpm-lock.yaml` | **누구도 편집 안 함**. 통합 시 `pnpm install` 1회로 재생성 |
| `packages/api/public/images/**` | Backend 소유. 인프라는 업로드 위해 읽기만 |
| `.github/workflows/` | 인프라 Unit이 신규 파일만 추가 |

이 규칙으로 세 Unit은 물리적으로 같은 파일을 편집하지 않으며, merge는 서로 다른 디렉터리의 추가/수정이 되어 충돌이 발생하지 않습니다.
