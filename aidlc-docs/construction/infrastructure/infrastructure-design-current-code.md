# Infrastructure Design — 현재 코드 실행용 (Interim)

**작성일**: 2026-08-12
**Unit**: 인프라 (Infrastructure)
**단계**: CONSTRUCTION - Infrastructure Design (interim 스코프)
**목표**: 현재 Inventrix 코드를 **수정 없이 그대로** AWS에 올려 실행할 수 있는 최소 인프라.

---

## 1. 스코프와 비-스코프

### 스코프 (이번 산출물)
- 현재 코드(SQLite, 로컬 이미지, 단일 프로세스)를 **단일 EC2**에서 실행
- CloudFormation으로 재현 가능한 IaC 형태
- 인터넷에서 접속 가능한 URL 제공

### 비-스코프 (이후 Backend unit 이후)
- RDS PostgreSQL, ASG/multi-AZ, S3 이미지, CloudFront, WAF, Secrets Manager
- 이유: 현재 코드가 stateful(로컬 SQLite 파일 + 로컬 디스크 이미지)이라 다중 instance가 성립하지 않음. 무상태화(Backend unit)가 선행되어야 확장형 인프라가 의미를 가짐.

## 2. 왜 단일 EC2인가 (제약 근거)

| 현재 코드 특성 | 인프라 함의 |
|----------------|-------------|
| `better-sqlite3` 로컬 파일 `inventrix.db` | 단일 writer, 공유 불가 → 단일 instance |
| 이미지가 `packages/api/public/images` 로컬 저장 | instance 로컬 디스크에 종속 → 단일 instance |
| in-memory rate limit | per-process → 다중 instance 시 무의미(현재는 무관) |

따라서 ASG/RDS를 지금 넣어도 데이터가 인스턴스마다 갈라지므로, 현재 코드에는 단일 EC2가 정확한 선택.

## 3. 아키텍처

```mermaid
flowchart LR
    User(["Browser"]) -->|HTTP 80| SG["Security Group<br/>80 from AllowedCidr"]
    SG --> EC2["EC2 (AL2023, t3.small)<br/>nginx + PM2 + Node 22"]
    subgraph EC2int["EC2 내부"]
        NG["nginx :80<br/>frontend dist + /api,/images proxy"]
        API["Express :3000 (PM2)"]
        DB[("SQLite inventrix.db<br/>로컬 파일")]
        IMG[("public/images<br/>로컬 디스크")]
        NG --> API
        API --> DB
        API --> IMG
    end
    EC2 -.-> ART[("S3 artifact bucket<br/>코드 tarball")]
    API -->|InvokeModel| BR["Amazon Bedrock<br/>Nova Canvas"]
    Op(["운영자"]) -->|SSM Session Manager| EC2
```

### 텍스트 대안
브라우저가 HTTP 80으로 Security Group을 통해 EC2에 접속한다. EC2 안에서 nginx가 frontend 정적 파일을 서빙하고 `/api`·`/images`를 로컬 Express(:3000, PM2)로 프록시한다. Express는 로컬 SQLite 파일과 로컬 이미지 디렉터리를 사용한다. EC2는 부팅 시 S3 artifact bucket에서 코드 tarball을 내려받아 빌드·실행한다. 이미지 생성은 Bedrock Nova Canvas를 호출한다. 운영자는 SSH가 아니라 SSM Session Manager로 접속한다.

## 4. 구성요소

| 구성요소 | 설명 | 기존 deploy.sh 대비 |
|----------|------|---------------------|
| EC2 (AL2023, t3.small) | nginx + PM2 + Node 22로 현재 코드 실행 | 동일 |
| Security Group | 80(HTTP) from AllowedCidr. SSH(22)·3000 미개방 | 개선: SSH·3000 미노출 |
| IAM Role + Instance Profile | `AmazonSSMManagedInstanceCore` + `bedrock:InvokeModel` + artifact bucket read | 개선: 액세스 키 불필요 |
| SSM Session Manager | 키 없이 운영 접속 | 개선: `.pem` 불필요 (C-1 회피) |
| S3 artifact bucket | 코드 tarball 전달 | 개선: scp 대신 재현 가능 |
| EIP | 고정 public IP | 선택 |

## 5. 코드 전달·부팅 흐름

1. 운영자가 helper 스크립트로 현재 repo를 tar(제외: node_modules, dist, .git, *.db, *.pem, aidlc-docs, .kiro)하여 S3 artifact bucket에 업로드
2. CloudFormation stack 배포
3. EC2 user-data: Node22/pnpm/pm2/nginx/빌드도구 설치 → S3에서 tarball 다운로드 → `pnpm install` → `pnpm build` → `pm2 start packages/api/dist/index.js` → nginx 구성
4. Express가 최초 기동 시 `initDb()`로 스키마 생성 + seed(기본 계정·24개 상품)
5. Outputs의 URL로 접속

## 6. 환경변수 (현재 코드가 읽는 것만)

| 변수 | 처리 | 비고 |
|------|------|------|
| `PORT` | 기본 3000 (미설정) | 현재 코드 기본값 사용 |
| `JWT_SECRET` | NoEcho 파라미터로 주입(선택) | 미설정 시 현재 코드의 fallback 사용(데모 한정, 비권장) |
| `AWS_REGION` | 파라미터 `BedrockRegion`로 주입 | 이미지 생성용 Bedrock 리전 |

> 주의: 현재 코드의 `JWT_SECRET` fallback(C-2)과 기본 계정(C-3)은 이 interim 단계에서 **그대로 남습니다**. 이는 "현재 코드 그대로 실행" 지시에 따른 것이며, 보안 해소는 Backend unit에서 이뤄집니다.

## 7. 알려진 제약·주의

- **Bedrock 리전**: 현재 코드는 `AWS_REGION` 미설정 시 `us-east-1`. `BedrockRegion`을 배포 리전(ap-northeast-2)으로 주면 그 리전에 Nova Canvas 모델 접근이 활성화되어 있어야 이미지 생성이 동작. 미활성 시 이미지 생성만 실패(나머지 기능 정상).
- **데이터 영속성 없음**: instance 교체·종료 시 SQLite와 생성 이미지 소실. interim 단계라 허용.
- **TLS**: 이 최소본은 HTTP 80. 필요 시 nginx 자체 서명 443 추가 가능(현재 deploy.sh 방식). 데모 접속엔 80으로 충분.
- **AllowedCidr 기본 0.0.0.0/0**: 인터넷 전체 개방. 워크샵 외에는 운영자 IP로 제한 권장.
- **기존 배포**: `setup_info.txt`의 us-east-1 instance는 별개이며 이 stack과 무관.

## 8. 산출물 파일

- `inventrix-code/infra/current-code/template.yaml` — CloudFormation
- `inventrix-code/infra/current-code/deploy.sh` — 패키징·업로드·배포 helper
- 코드(`packages/**`)는 **미변경**

## 9. 승인·실행 게이트

실제 `aws cloudformation deploy`는 **비용과 실제 리소스**를 발생시키므로 이 문서 생성만으로 자동 실행하지 않습니다. 배포는 운영자가 계정·리전·비용을 확인한 뒤 명시적으로 트리거합니다(아래 helper 사용).
