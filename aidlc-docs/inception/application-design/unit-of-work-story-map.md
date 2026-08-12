# 요구사항 → Unit 매핑

**작성일**: 2026-08-12
**단계**: INCEPTION - Units Generation
**주석**: User Stories 단계를 SKIP했으므로 story 대신 requirements.md의 요구사항(FR/NFR)을 Unit에 매핑합니다.

---

## 1. 기능 요구사항 매핑

| 요구 | 내용 | Unit |
|------|------|------|
| FR-1, FR-2 | 14개 transaction 보존 / 응답 변경 4건 | Backend (IC-1로 Frontend와 정렬) |
| FR-3, FR-4 | `/health`, `/ready` | Backend |
| FR-5~11 | PostgreSQL 전환, schema/seed/migration | Backend |
| FR-12~15 | 주문 무결성 (transaction, 원자적 재고) | Backend |
| FR-16~19 | 입력 검증(Zod), 오류 처리 | Backend |
| FR-20, FR-21 | S3 이미지 업로드 코드 | Backend |
| FR-22 | express.static 제거 | Backend |
| FR-23 | 이미지 URL `/images/<key>` (IC-3) | Backend (형식) + 인프라 (라우팅) |
| FR-24 | 24개 seed 이미지 S3 업로드 | 인프라 |
| FR-25 | 금액 문자열 표시 (`formatMoney`) | Frontend |
| FR-26 | `apiClient` 통합 | Frontend |
| FR-27 | `.env.development/production` | Frontend |
| FR-28 | vite production build | Frontend |
| FR-29 | `deploy-frontend.sh` | Frontend |
| FR-30~32 | 환경변수 외부화, config, startup 검증 | Backend (이름은 IC-2) |
| FR-33 | CORS `ALLOWED_ORIGINS` | Backend |
| FR-34~41 | VPC/ALB/ASG/RDS/S3/CloudFront/SG | 인프라 |
| FR-42 | IAM role/instance profile | 인프라 |
| FR-43 | SSM Session Manager | 인프라 |
| FR-44 | Secrets Manager | 인프라 (Backend가 IC-2로 소비) |
| FR-45~50 | parameter, artifact 버킷, WAF, outputs, Conditions, snapshot | 인프라 |
| FR-51 | CI pipeline | 인프라 |
| FR-52 | 구조적 logging (앱 코드) | Backend |
| FR-53 | CloudWatch 알람 | 인프라 |
| FR-54 | linter/formatter | Backend + Frontend (각 package 소유 범위) |

## 2. 비기능 요구사항 매핑

| 요구 | 내용 | Unit |
|------|------|------|
| NFR-TEST-1~3 | characterization + unit test, test seam | Backend |
| NFR-SEC-1 | JWT 필수화 (C-2) | Backend |
| NFR-SEC-2 | instance role 사용 | 인프라 |
| NFR-SEC-3 | Secrets Manager | 인프라 (Backend 소비) |
| NFR-SEC-4 | 계정 seed 분리 (C-3) | Backend |
| NFR-SEC-5 | SSM, SSH 제거 (C-1) | 인프라 |
| NFR-SEC-6 | S3 private + OAC | 인프라 |
| NFR-SEC-7 | WAF rate limit | 인프라 |
| NFR-SEC-8 | CORS 제한 | Backend |
| NFR-REL-1 | Multi-AZ, ASG Min 2 | 인프라 |
| NFR-REL-2 | 동시성 주문 무결성 | Backend |
| NFR-REL-3 | liveness/readiness 분리 | Backend(엔드포인트) + 인프라(health check 연결) |
| NFR-REL-4 | 백업/snapshot | 인프라 |
| NFR-REL-5 | stateless | Backend(코드) + 인프라(토폴로지) |
| NFR-PERF-1 | 수평 확장 | 인프라 |
| NFR-PERF-2 | 동기 blocking 감소 (pg, bcryptjs) | Backend |
| NFR-PERF-3 | index | Backend |
| NFR-PERF-4 | artifact 다운로드 부팅 | 인프라 |
| NFR-MAINT-1~4 | IaC, migration, CI, 단일 template | Backend(migration) + 인프라(IaC/CI) |
| NFR-COST-1~2 | 환경별 축소, VPC endpoint | 인프라 |

## 3. Unit별 요구사항 수 요약

| Unit | 주요 FR | 주요 NFR | 비고 |
|------|---------|----------|------|
| Frontend | FR-25~29, FR-54(부분) | - | 가장 작음, 독립성 높음 |
| 인프라 | FR-24, FR-34~51, FR-53 | 보안·신뢰성·성능·비용 대부분 | 런타임 계약(IC-2/IC-3) 제공 |
| Backend | FR-1~23, FR-30~33, FR-52, FR-54(부분) | TEST 전체, SEC 일부, REL 일부, PERF 일부 | 가장 큼, 내부 4단계 순서 |

## 4. 경계 검증

- 모든 FR/NFR이 정확히 하나의 주 Unit에 귀속되었다(경계에 걸치는 항목은 IC로 분리해 각 Unit이 자기 몫만 담당).
- IC로 분리된 항목(FR-23, FR-44, NFR-REL-3/5, FR-54): 각 Unit이 편집하는 파일이 다르므로 오버랩 없음.
- 누락된 요구사항 없음.
