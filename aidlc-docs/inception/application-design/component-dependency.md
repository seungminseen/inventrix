# 컴포넌트 의존 관계와 통신 패턴

**작성일**: 2026-08-12
**단계**: INCEPTION - Application Design

---

## 1. Backend 의존 그래프

```mermaid
flowchart TD
    subgraph Entry["진입"]
        idx["index.ts<br/>composition root"]
        cfg["config"]
    end
    subgraph Mw["middleware"]
        rc["requestContext"]
        auth["authenticate / requireAdmin"]
        val["validate (Zod)"]
        ah["asyncHandler"]
        eh["errorHandler"]
    end
    subgraph Routes["routes"]
        rAuth["auth"]
        rProd["products"]
        rOrd["orders"]
        rAna["analytics"]
        rHealth["health"]
    end
    subgraph Svc["services"]
        os["OrderService"]
        img["ImageGenerator"]
    end
    subgraph Repo["repositories"]
        ur["UserRepository"]
        pr["ProductRepository"]
        or["OrderRepository"]
        ar["AnalyticsRepository"]
    end
    subgraph Util["utils"]
        db["Database (pg Pool)"]
        pw["passwordHasher (bcryptjs)"]
        tok["token (jwt)"]
        log["logger"]
        st["imageStorage (S3)"]
    end

    idx --> cfg
    idx --> Mw
    idx --> Routes
    cfg --> db
    cfg --> tok
    cfg --> st
    auth --> tok

    rAuth --> ur
    rAuth --> pw
    rAuth --> tok
    rProd --> pr
    rProd --> img
    rOrd --> os
    rAna --> ar
    rHealth --> db

    os --> or
    os --> pr
    os --> db
    img --> st

    ur --> db
    pr --> db
    or --> db
    ar --> db

    Routes --> val
    Routes --> ah
    idx --> eh
    Mw --> log
    Svc --> log
```

### 텍스트 대안
`index.ts`가 config, middleware, routes를 조립한다. config는 Database·token·imageStorage에 설정을 공급한다. auth route는 UserRepository·passwordHasher·token을, products route는 ProductRepository와 ImageGenerator를, orders route는 OrderService를, analytics route는 AnalyticsRepository를, health route는 Database를 사용한다. OrderService는 OrderRepository·ProductRepository·Database(transaction)에 의존하고, ImageGenerator는 imageStorage에 의존한다. 모든 repository는 Database를 통해 SQL을 실행한다. 모든 route는 validate와 asyncHandler를 거치고, errorHandler가 최종 오류를 처리하며, middleware와 service는 logger를 사용한다.

**핵심 규칙**: route는 repository를 직접(또는 service를 통해) 호출하지만 `pg`를 직접 만지지 않는다. SQL은 repository에만 존재한다(Q2=A). service 계층은 orders와 image에만 존재한다(Q1=A).

---

## 2. 의존 매트릭스 (backend)

| 컴포넌트 | 의존 대상 |
|----------|-----------|
| index.ts | config, 모든 middleware, 모든 routes, errorHandler |
| config | (없음) |
| Database | config |
| authenticate/requireAdmin | token |
| validate | (Zod schema) |
| errorHandler | logger |
| requestContext | logger |
| auth route | UserRepository, passwordHasher, token, validate, asyncHandler |
| products route | ProductRepository, ImageGenerator, validate, authenticate, requireAdmin, asyncHandler |
| orders route | OrderService, validate, authenticate, asyncHandler |
| analytics route | AnalyticsRepository, authenticate, requireAdmin, asyncHandler |
| health route | Database |
| OrderService | OrderRepository, ProductRepository, Database |
| ImageGenerator | imageStorage, config |
| UserRepository/ProductRepository/OrderRepository/AnalyticsRepository | Database |
| imageStorage | config (S3 설정), AWS SDK |
| token | config |
| passwordHasher | (bcryptjs) |

순환 의존 없음. 방향은 route → service/repository → Database로 단방향.

---

## 3. Frontend 의존 그래프

```mermaid
flowchart TD
    main["main.tsx"] --> app["App.tsx"]
    app --> ctx["AuthContext"]
    app --> layout["Layout"]
    app --> pages["pages/*"]
    ctx --> api["apiClient"]
    pages --> api
    pages --> money["formatMoney"]
    layout --> ctx
    api --> env["import.meta.env.VITE_API_URL"]
```

### 텍스트 대안
`main.tsx`가 `App.tsx`를 렌더하고, App은 AuthContext·Layout·pages를 조립한다. AuthContext와 pages는 apiClient를 통해서만 서버와 통신한다(직접 fetch 제거, FR-26). pages는 금액 표시에 formatMoney를 사용한다(FR-25). apiClient는 base URL을 `VITE_API_URL`에서 얻는다(FR-27).

**핵심 규칙**: 페이지는 `fetch`를 직접 호출하지 않고 apiClient만 사용한다. 도메인 타입은 frontend 로컬 유지(Q7=A).

---

## 4. 런타임 통신 패턴 (배포 시)

```mermaid
flowchart LR
    User(["Browser"]) -->|HTTPS| WAF["WAF"]
    WAF --> CF["CloudFront"]
    CF -->|default| S3FE[("S3 frontend")]
    CF -->|/images/*| S3IMG[("S3 images")]
    CF -->|/api/*<br/>no cache, Auth 전달| ALB["ALB"]
    ALB -->|:3000| APP["ASG app instances"]
    APP --> RDS[("RDS PostgreSQL")]
    APP -->|PutObject| S3IMG
    APP -->|InvokeModel| BR["Bedrock"]
    APP -->|GetSecretValue| SM["Secrets Manager"]
    APP -->|logs| CW["CloudWatch Logs"]
```

### 텍스트 대안
브라우저 요청은 WAF → CloudFront를 거친다. CloudFront는 default 경로를 S3 frontend, `/images/*`를 S3 images, `/api/*`를 (캐시 없이 Authorization 전달) ALB로 라우팅한다. ALB는 port 3000의 ASG 앱 인스턴스로 전달한다. 앱은 RDS에서 데이터를, Bedrock으로 이미지 생성을, S3에 이미지 업로드를, Secrets Manager에서 자격증명을 사용하고, CloudWatch로 로그를 보낸다.

---

## 5. 통신 패턴 요약

| 경로 | 프로토콜/방식 | 비고 |
|------|--------------|------|
| Browser → 앱 | HTTPS → WAF → CloudFront → ALB → HTTP:3000 | `/api/*`만 ALB로 |
| route → service/repository | in-process 함수 호출 | 동기 코드, 내부는 async/await |
| repository → RDS | pg Pool, parameterized query | transaction은 withTransaction |
| 앱 → Bedrock/S3/Secrets | AWS SDK, IAM role 자격증명 | 액세스 키 미사용 (FR-42) |
| frontend → api | apiClient (fetch 래핑) | 단일 진입점 |
