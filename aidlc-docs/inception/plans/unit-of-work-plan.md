# Unit of Work 계획

**작성일**: 2026-08-12
**단계**: INCEPTION - Units Generation
**상태**: 생성 완료 (사용자 지시 반영, 승인 대기)

## 사용자 지시 (확정된 분해 전략)

- Unit은 **정확히 3개**: 1) Frontend, 2) 인프라(Infrastructure), 3) Backend
- 세 사람이 **병렬**로 작업
- **코드 오버랩 최소화(가능하면 0)** — 같은 파일을 둘 이상이 편집하지 않도록
- **merge 시 충돌·에러가 없도록** 경계를 명확히

사용자가 분해 축(계층별 3분할)을 직접 지정했고 즉시 진행을 지시했으므로, 별도 질문 gate 없이 계획+생성을 수행합니다. 제가 내린 판단(interface contract 방식, 공유 파일 처리)은 아래에 명시했으니 승인 단계에서 조정 가능합니다.

## 핵심 merge-safety 메커니즘

1. **File 소유권 분리**: 각 Unit이 서로 겹치지 않는 디렉터리/파일 집합을 소유. 두 Unit이 같은 파일을 편집하지 않음. (상세: `unit-of-work-dependency.md`의 file-ownership matrix)
2. **고정 Interface Contract 3종**: Unit 간 맞물리는 지점을 코드가 아닌 합의 문서로 먼저 고정. 각 Unit은 자기 파일만 수정하면서 contract를 구현/소비.
   - IC-1 API 응답 계약 (Backend 구현 ↔ Frontend 소비)
   - IC-2 환경변수 계약 (Backend 소비 ↔ 인프라 제공)
   - IC-3 이미지 URL/라우팅 계약 (Backend ↔ 인프라 ↔ Frontend 정렬)
3. **공유 파일 규칙**:
   - 각 package의 `package.json`은 해당 Unit이 소유 (Backend는 `packages/api/package.json`, Frontend는 `packages/frontend/package.json`).
   - root `pnpm-lock.yaml`은 **어느 Unit도 손으로 편집하지 않음**. 통합 시 `pnpm install` 1회로 재생성.
   - `infra/`는 CloudFormation(YAML)이며 pnpm package가 아니므로 `pnpm-workspace.yaml` 변경 불필요.

## 작업 단계 체크리스트

- [x] 사용자 지시(3-Unit, 병렬, 무충돌) 해석
- [x] 계층별 Unit 경계 정의 (Frontend / 인프라 / Backend)
- [x] 이전 6-phase 로드맵(U0~U6)을 3-Unit에 매핑
- [x] file-ownership matrix 작성 (겹침 0 검증)
- [x] Interface Contract 3종 정의 (IC-1/IC-2/IC-3)
- [x] 공유 파일(lockfile/workspace/package.json) 처리 규칙 확정
- [x] Unit 간 의존과 통합 순서 정의
- [x] `unit-of-work.md` 생성
- [x] `unit-of-work-dependency.md` 생성 (matrix + contracts + merge 전략)
- [x] `unit-of-work-story-map.md` 생성 (요구사항→Unit 매핑, user story 미실행이므로)
- [x] Mermaid 검증

## 이전 로드맵과의 매핑

| 이전 Phase/Unit | 3-Unit 귀속 |
|-----------------|-------------|
| U0 test 안전망 | Backend |
| U1 주문 무결성 | Backend |
| U2 PostgreSQL 이관 | Backend |
| U3 무상태화 (앱 코드: S3 업로드, health/ready, config, CORS) | Backend |
| U3 무상태화 (인프라: S3 버킷, CloudFront 라우팅) | 인프라 |
| U4 인프라 (CloudFormation, IAM, Secrets Manager, WAF) | 인프라 |
| U5 frontend | Frontend |
| U6 CI/관측성 (CI pipeline, 알람) | 인프라 |
| U6 관측성 (앱 구조적 logging 코드) | Backend |

## 가정 (승인 시 조정 가능)

- **A**: 24개 seed 이미지의 S3 업로드는 인프라 Unit의 배포 스크립트가 담당(파일은 Backend 소유 경로에 그대로 두고 인프라는 읽기만). Backend는 `express.static`만 제거.
- **B**: root `pnpm-lock.yaml`은 통합 시 재생성. 세 Unit 중 누구도 편집하지 않음.
- **C**: CI workflow 파일(`.github/workflows/`)은 인프라 Unit 소유. 기존 `sync-aidlc-rules.yml`은 건드리지 않고 신규 파일만 추가.
