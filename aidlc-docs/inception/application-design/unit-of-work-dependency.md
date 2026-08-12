# Unit 의존 관계 · File 소유권 · Merge 전략

**작성일**: 2026-08-12
**단계**: INCEPTION - Units Generation
**목적**: 세 Unit이 코드 오버랩 없이 병렬 작업하고 무충돌로 merge되도록 file 소유권과 interface contract를 고정한다.

---

## 1. File 소유권 매트릭스 (오버랩 0 검증)

| 경로 | Frontend | 인프라 | Backend | 비고 |
|------|:--------:|:------:|:-------:|------|
| `packages/frontend/**` | 소유 | - | - | |
| `packages/api/src/**` | - | - | 소유 | |
| `packages/api/schema.sql`, `seed.sql`, `migrations/**` | - | - | 소유 | |
| `packages/api/package.json`, `.env.example` | - | - | 소유 | |
| `packages/api/public/images/**` | - | 읽기 | 소유 | 인프라는 업로드용 읽기만 |
| `infra/**` | - | 소유 | - | CloudFormation, 스크립트 |
| `infra/bootstrap/**` (health stub) | - | 소유 | - | 인프라 선행 검증용 최소 artifact |
| `.github/workflows/ci.yml` (신규) | - | 소유 | - | 기존 파일 미변경 |
| root `package.json` | - | (필요시) | - | 원칙 변경 없음 |
| root `pnpm-workspace.yaml` | - | - | - | 변경 불필요 |
| root `pnpm-lock.yaml` | 재생성 | 재생성 | 재생성 | 편집 금지, 통합 시 1회 재생성 |

**결론**: 편집 대상 파일 기준으로 세 Unit의 소유 집합은 서로소(disjoint)다. 유일한 공유 접점인 `pnpm-lock.yaml`은 편집이 아니라 통합 시 재생성으로 처리하므로 hand-edit 충돌이 발생하지 않는다.

---

## 2. Unit 의존 그래프

```mermaid
flowchart TD
    subgraph Contracts["고정 Interface Contracts (사전 합의)"]
        IC1["IC-1 API 응답 계약"]
        IC2["IC-2 환경변수 계약"]
        IC3["IC-3 이미지 URL/라우팅 계약"]
    end

    BE["Unit 3 Backend"]
    FE["Unit 1 Frontend"]
    INF["Unit 2 인프라"]

    BE -->|구현| IC1
    FE -->|소비| IC1
    BE -->|소비| IC2
    INF -->|제공| IC2
    BE -->|생산 /images/key| IC3
    INF -->|정의 behavior| IC3
    FE -->|소비 /api| IC3
```

### 텍스트 대안
세 Unit은 서로의 코드에 직접 의존하지 않고 3개의 contract를 통해서만 맞물린다. Backend는 IC-1(응답)을 구현하고 Frontend가 소비한다. 인프라는 IC-2(환경변수)를 제공하고 Backend가 소비한다. IC-3(이미지 URL/라우팅)은 Backend가 `/images/<key>`를 생산하고 인프라가 CloudFront behavior를 정의하며 Frontend가 `/api`를 소비하는 형태로 세 Unit이 정렬된다.

**핵심**: contract가 먼저 합의되면 세 Unit은 각자 자기 파일만 수정하며 독립적으로 진행할 수 있다. 코드 수준 의존이 없으므로 병렬 작업과 merge가 안전하다.

---

## 3. Interface Contract (merge-safety의 핵심)

### IC-1 — API 응답 계약 (Backend 구현 ↔ Frontend 소비)

Backend가 보장하고 Frontend가 신뢰하는 계약. 코드 공유 없이 이 문서로만 합의.

| 항목 | 계약 |
|------|------|
| endpoint 경로·method | 기존 14개 유지 + `GET /health`, `GET /ready` 신규 |
| 요청 body 형식 | 기존과 동일 |
| 금액 필드 타입 | **string** (`price`, `subtotal`, `gst`, `total`, `revenue` 등) — FR-2a |
| `created_at` | ISO 8601 문자열 — FR-2b |
| 오류 형식 | `{ "error": "message" }` — FR-19, Q8=A |
| `DELETE /api/products/:id` | soft delete, 204 — FR-2c |
| `/health` | 200 고정, DB 미검사 — FR-3 |
| `/ready` | 200 `{status:"healthy",db:"connected"}` / 503 — FR-4 |

Frontend는 이 계약에 맞춰 `formatMoney`(문자열 수용)와 `apiClient`(오류·401 처리)를 구현한다. Backend가 이 계약을 어기지 않는 한 두 Unit은 서로의 파일을 볼 필요가 없다.

### IC-2 — 환경변수 계약 (인프라 제공 ↔ Backend 소비)

앱이 읽는 환경변수 이름을 고정. 인프라는 이 이름들로 값을 주입(Secrets Manager/launch template), Backend `config`는 이 이름들을 읽는다.

| 환경변수 | 제공 주체 | 비고 |
|----------|----------|------|
| `PORT` | 인프라(기본 3000) | |
| `JWT_SECRET` | 인프라(Secrets Manager) | 필수, 기본값 없음 |
| `DATABASE_HOST/PORT/NAME/USER/PASSWORD` | 인프라(RDS + Secrets Manager) | |
| `S3_BUCKET_NAME`, `S3_REGION` | 인프라(이미지 버킷) | |
| `CLOUDFRONT_URL` | 인프라(선택) | |
| `ALLOWED_ORIGINS` | 인프라 | CORS |

"Secrets Manager 값을 env로 어떻게 주입하는가"의 구체 방식은 인프라 Unit의 Infrastructure Design에서 확정하되, **이름 계약은 여기서 고정**되므로 Backend는 인프라 완성 전에도 개발을 진행할 수 있다.

### IC-3 — 이미지 URL / 라우팅 계약 (3-Unit 정렬)

| 항목 | 계약 |
|------|------|
| Backend가 반환하는 이미지 URL | 상대 경로 `/images/<key>` — FR-23 |
| S3 업로드 key 규칙 | `<timestamp>-<slug>.png` (기존 규칙 유지) |
| CloudFront `/images/*` | 이미지 S3 버킷(OAC)으로 라우팅 — 인프라 |
| CloudFront `/api/*` | ALB로 라우팅, 캐시 없음, `Authorization` 전달 — 인프라 |
| Frontend | 상대 경로 그대로 사용 (`<img src="/images/...">`, `VITE_API_URL=/api`) |

기존 24개 카탈로그 행의 `image_url`(`/images/laptop.png` 등)이 그대로 유효하다. Backend는 URL 형식만 지키면 되고, S3/CloudFront 매핑은 인프라가 책임진다.

---

## 4. Unit 의존 매트릭스

| Unit | 의존 대상 | 의존 성격 | 코드 결합? |
|------|-----------|----------|:----------:|
| Frontend | IC-1, IC-3 | 계약 소비 | 없음 |
| 인프라 | IC-2, IC-3, (IC-1의 health/ready 존재) | 계약 제공/정의 | 없음 |
| Backend | IC-1(구현), IC-2(소비), IC-3(생산) | 계약 구현/소비 | 없음 |

세 Unit 사이에 **소스 코드 import 의존이 없다.** 모든 결합은 런타임 계약(HTTP 응답, 환경변수, URL 경로)이며 문서로 사전 고정된다.

---

## 5. 권장 진행·통합 순서 (인프라 우선)

**사용자 지시 (2026-08-12 업데이트)**: 인프라를 **먼저 구현·배포·검증**한 뒤, Frontend와 Backend를 **병렬로 개발**하고, 이후 두 앱 artifact를 인프라에 **합쳐서 실행**한다.

이 순서의 이점: Backend/Frontend가 처음부터 **실제로 프로비저닝된** RDS·S3·Secrets Manager·CloudFront를 상대로 개발·검증하므로, IC-2(환경변수)·IC-3(라우팅) 계약이 문서가 아니라 실물로 확정된 상태에서 앱을 붙인다.

### Chicken-and-egg 처리 — health stub
인프라를 먼저 세우면 ASG/ALB에 붙을 실제 앱 artifact가 아직 없다. 이를 위해 인프라 Unit이 `GET /health`(200 고정)와 `GET /ready`만 응답하는 **최소 health stub artifact**를 초기 artifact로 배포한다. 이것으로 VPC/ALB/ASG/RDS/S3/CloudFront/WAF/artifact 파이프라인 전체를 독립 검증한다. 이후 Backend의 실제 artifact가 **같은 artifact 위치를 교체**하므로 인프라 stack 변경 없이 앱이 올라간다. stub는 `infra/bootstrap/**`에 두어 인프라 Unit이 소유(다른 Unit과 오버랩 없음).

```mermaid
flowchart TD
    C["0. IC-1/IC-2/IC-3 합의<br/>(3인 공동, 착수 전)"]
    C --> INF["1. 인프라 Unit 단독 선행<br/>CloudFormation 구현 + 배포"]
    INF --> V1["2. 인프라 검증<br/>health stub로 ALB/ASG/RDS/S3/CloudFront 확인"]
    V1 --> PAR["3. Frontend + Backend 병렬 개발<br/>(실제 프로비저닝된 인프라 대상)"]
    PAR --> BE["4a. Backend artifact 배포<br/>stub 교체, migration 실행"]
    PAR --> FE["4b. Frontend 번들 배포<br/>S3 sync + CloudFront invalidation"]
    BE --> INT["5. 인프라와 합쳐 실행<br/>3-Unit 통합"]
    FE --> INT
    INT --> V2["6. pnpm install 재생성<br/>+ 통합 e2e 검증"]
```

### 텍스트 대안
착수 전 3인이 IC-1/IC-2/IC-3를 합의한다. (1) 인프라 Unit이 먼저 CloudFormation을 구현·배포한다. (2) health stub artifact로 ALB·ASG·RDS·S3·CloudFront·WAF·artifact 파이프라인을 독립 검증한다. (3) 검증된 인프라를 대상으로 Frontend와 Backend를 병렬 개발한다. (4a) Backend 실제 artifact가 stub를 교체하고 migration을 실행한다. (4b) Frontend 번들을 S3에 배포하고 CloudFront를 invalidation한다. (5) 두 앱을 인프라와 합쳐 실행한다. (6) `pnpm install`로 lockfile을 재생성하고 통합 e2e를 검증한다.

### 통합 checkpoint
- **1~2 인프라 선행 후**: `aws cloudformation deploy` 성공, ALB DNS 응답, ALB target이 health stub의 `/health`로 healthy, RDS 연결 가능(빈 스키마), S3 버킷·Secrets·CloudFront·WAF 생성 확인. Outputs(ALB DNS, CloudFront domain, RDS endpoint, S3 이름) 확보.
- **3 병렬 개발 중**: Backend는 characterization/unit test green(로컬은 SQLite 또는 로컬 PostgreSQL, CI는 PostgreSQL). Frontend는 apiClient·formatMoney 동작(IC-1 mock 또는 인프라의 실제 endpoint 대상).
- **4a Backend 배포 후**: 실제 artifact가 stub 교체, migration으로 스키마·seed 적용, `/ready`가 실제 DB 연결로 200, PostgreSQL 기준 test green.
- **4b Frontend 배포 후**: CloudFront default가 신규 번들 서빙, 금액 문자열 표시·401 처리 확인.
- **5~6 통합**: CloudFront `/images/*`·`/api/*` 라우팅 확인, 3-Unit 통합 e2e(로그인 → 주문 → 이미지 생성 → 대시보드), lockfile 재생성.

---

## 6. 충돌 위험 점검 결과

| 잠재 위험 | 해소 방법 |
|-----------|----------|
| API 계약 변경(FR-2a)이 Frontend·Backend 양쪽에 영향 | IC-1로 사전 고정, 두 Unit이 각자 파일만 수정 |
| root `pnpm-lock.yaml` 동시 편집 | 편집 금지, 통합 시 재생성 |
| `pnpm-workspace.yaml` 변경 | infra는 pnpm package 아님 → 변경 불필요 |
| 24개 이미지 이관 시 파일 이동 | 파일은 Backend 소유 경로 유지, 인프라는 읽기만 |
| 환경변수 이름 불일치 | IC-2로 이름 고정 |
| 이미지 URL 형식 불일치 | IC-3로 `/images/<key>` 고정 |
| CI 파일 충돌 | 인프라가 신규 파일만 추가, 기존 미변경 |

**결론**: file 소유권 서로소 + 계약 3종 사전 고정으로, 세 Unit은 코드 오버랩 없이 병렬 작업하고 merge 시 충돌이 발생하지 않는다.
