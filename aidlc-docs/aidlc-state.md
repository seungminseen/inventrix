# AI-DLC State Tracking

## Project Information
- **Project Name**: Inventrix
- **Project Type**: Brownfield
- **Start Date**: 2026-08-12T01:59:29Z
- **Current Phase**: CONSTRUCTION (Infrastructure unit, interim scope)
- **Current Stage**: Interim infra DEPLOYED and verified. Current code live at http://100.50.35.170 (us-east-1, stack inventrix-interim, instance i-0b736ca90e6dd0109).

## Workspace State
- **Existing Code**: Yes
- **Reverse Engineering Needed**: Yes
- **Workspace Root**: /Users/1112274/Downloads/NetworkCoE/AWSedu/260812_3rdDay/aidlc-brownfield-workshop-template-main
- **Application Code Root**: inventrix-code/
- **Programming Languages**: TypeScript, Bash
- **Build System**: pnpm workspaces (tsc for api, Vite for frontend)
- **Project Structure**: Monorepo, 2 packages (api, frontend)

## Code Location Rules
- **Application Code**: Workspace root, specifically `inventrix-code/` (NEVER in aidlc-docs/)
- **Documentation**: aidlc-docs/ only
- **Structure patterns**: See code-generation.md Critical Rules

## Extension Configuration
Decided during Requirements Analysis on 2026-08-12T03:10:00Z.

| Extension | Enabled | Decided At |
|-----------|---------|------------|
| Security Baseline | No | Requirements Analysis |
| Resiliency Baseline | No | Requirements Analysis |
| Property-Based Testing | No | Requirements Analysis |

All three opt-in extensions were declined by the user (Q9=B, Q10=B, Q11=C). No extension rule files are loaded. These extensions are skipped at every subsequent stage; each skip is logged in audit.md. Note: concrete security and resiliency work remains in scope as ordinary functional/non-functional requirements (the user declined the AI-DLC rule-enforcement layer, not the underlying work).

## Stage Progress

### INCEPTION PHASE
- [x] Workspace Detection - Completed on 2026-08-12T01:59:29Z
- [x] Reverse Engineering - Approved by user on 2026-08-12T02:20:00Z
- [x] Requirements Analysis - Approved by user on 2026-08-12T03:40:00Z
- [x] User Stories - SKIPPED (migration/refactor, no new user-facing features, user did not opt in)
- [x] Workflow Planning - Approved by user on 2026-08-12T04:00:00Z
- [x] Application Design - Approved by user on 2026-08-12T04:45:00Z. Decisions Q1-Q8 all A
- [x] Units Generation - 4 artifacts generated 2026-08-12T04:45:00Z (awaiting user approval). User-directed 3-unit layer split (Frontend / Infrastructure / Backend), disjoint file ownership, 3 interface contracts (IC-1 API response, IC-2 env vars, IC-3 image URL/routing) for conflict-free parallel merge

### CONSTRUCTION PHASE (per execution plan - all EXECUTE)
- [ ] Functional Design - EXECUTE (per-unit)
- [ ] NFR Requirements - EXECUTE (per-unit)
- [ ] NFR Design - EXECUTE (per-unit)
- [ ] Infrastructure Design - EXECUTE (per-unit)
- [ ] Code Generation - EXECUTE (per-unit)
- [ ] Build and Test - EXECUTE

## Execution Plan Summary
- **Plan location**: aidlc-docs/inception/plans/execution-plan.md
- **Risk level**: High
- **Stages to execute**: Application Design, Units Generation, then per-unit Functional/NFR/NFR Design/Infrastructure Design/Code Generation, then Build and Test
- **Stages skipped**: User Stories (no new user-facing capability)
- **Proposed units (superseded)**: U0-U6 7-phase draft in execution-plan.md
- **Final units (Units Generation, user-directed)**: 3 units by layer
  - Unit 1 Frontend: packages/frontend/** (FR-25~29)
  - Unit 2 Infrastructure: infra/**, CI, deploy/upload scripts (FR-24, FR-34~51, FR-53)
  - Unit 3 Backend: packages/api/** + schema/seed/migration/tests (FR-1~23, FR-30~33, FR-52, NFR-TEST-*)
  - Merge safety: disjoint file ownership; pnpm-lock.yaml regenerated at integration (not hand-edited); 3 frozen interface contracts IC-1/IC-2/IC-3
  - Backend internal order: Phase 0 test/security -> Phase 1 integrity -> Phase 2 PostgreSQL -> Phase 3 statelessness(app)
  - Integration order: Backend -> Frontend -> Infrastructure -> pnpm install regen + verify

### OPERATIONS PHASE
- [ ] Operations - Placeholder

## Reverse Engineering Status
- [x] Reverse Engineering - Artifacts generated on 2026-08-12T01:59:29Z
- **Artifacts Location**: aidlc-docs/inception/reverse-engineering/
- **Approval Status**: Approved by user on 2026-08-12T02:20:00Z

### Artifacts
- [x] business-overview.md - business context, 14 business transactions, business dictionary
- [x] architecture.md - system architecture, component descriptions, data flows, integration and infrastructure
- [x] code-structure.md - build system, module graph, file inventory, design patterns, critical dependencies
- [x] api-documentation.md - 14 REST endpoints, internal APIs, 4 data models, ERD
- [x] interaction-diagrams.md - per-transaction sequence diagrams and component map
- [x] component-inventory.md - package and module inventory with counts
- [x] technology-stack.md - languages, frameworks, cloud services, tooling, environment variables
- [x] dependencies.md - internal and external dependencies, overrides, risk summary
- [x] code-quality-assessment.md - test coverage, security findings, technical debt register
- [x] reverse-engineering-timestamp.md - metadata, method, limitations, staleness guidance

### Analysis Summary
- Architecture style: modular monolith (React SPA + single Express service + SQLite)
- Packages: 2 application, 0 infrastructure, 0 shared, 0 test
- Business transactions: 14
- REST endpoints: 14 plus one static asset route
- Database tables: 4 (users, products, orders, order_items)
- External runtime service: Amazon Bedrock `amazon.nova-canvas-v1:0`
- Test coverage: 0 percent (no test infrastructure)
- Critical findings: 3, High: 5, Medium: 12, Low: 14
- Technical debt items registered: 15 (TD-1 to TD-15)

## Requirements Analysis Status
- **Depth**: Comprehensive (revised from Standard once intent was known)
- **Request Type**: Migration + Refactoring + Enhancement
- **Scope**: System-wide (packages/api, packages/frontend, new infra/)
- **Complexity**: Complex
- **Artifacts so far**:
  - [x] improvement-direction-proposal.md - PO plan vs RE findings, 5 blockers, 6 migration landmines, 6-phase roadmap
  - [x] requirement-verification-questions.md - 11 decisions, all answered
  - [x] requirements.md - Comprehensive depth, 54 functional + 20+ non-functional requirements, full RE traceability

### Confirmed Decisions (from answers)
- D-1 Test safety net (Phase 0): INCLUDED
- D-2 Scope: full Phase 0-6 including CI and CloudWatch
- D-3 Order integrity: INCLUDED (ASG prerequisite)
- D-4 Money: NUMERIC(12,2), frontend handles string
- D-5 Product delete: soft delete
- D-6 Rate limit: AWS WAF
- D-7 Domain/ACM: custom domain, 2 certificates
- D-8 Artifact: CI build to S3, instance runs only
- D-9 Extensions: all declined (Security/Resiliency/PBT = No)

### Next Stage Assessment (for Workflow Planning)
- User Stories: recommend SKIP. This is a migration/refactor of an existing system with a fixed, already-documented transaction set (BT-01..BT-14); no new user-facing capabilities are added. User may opt in.
- Application Design: recommend EXECUTE. New domain/service layer (order logic extraction), new infra topology, apiClient.
- Units Generation: recommend EXECUTE. The 6-phase roadmap is the natural unit decomposition.

### Target Architecture (from PO input)
- Persistence: SQLite file to Amazon RDS PostgreSQL Multi-AZ
- Images: local filesystem to S3, served via CloudFront
- Compute: single EC2 to ALB + Auto Scaling Group (Min 2, Max 6) in private subnets
- Frontend: nginx static to S3 + CloudFront
- IaC: deploy.sh to CloudFormation (infra/template.yaml)
- Region: ap-northeast-2

### Blockers Identified in PO Specification
1. No EC2 IAM role or instance profile - app cannot reach Bedrock, S3 or Secrets Manager
2. Single ACM certificate parameter - CloudFront needs us-east-1, ALB needs ap-northeast-2
3. Deployment artifact source undefined - ASG scale-out has no code source
4. Deep DB health check wired to ALB - cascading failure risk on RDS disruption
5. Critical findings C-1 (private key in tree) and C-3 (seeded default admin credentials) unaddressed

## Next Step
User answers the 11 questions in aidlc-docs/inception/requirements/requirement-verification-questions.md, then requirements.md is generated (Step 7).


## Interim Infrastructure (Current Code) - Status
- **Goal**: run the current unmodified Inventrix code on a single EC2 (lift-and-shift). Not the full target architecture.
- **Artifacts**:
  - aidlc-docs/construction/infrastructure/infrastructure-design-current-code.md (design, Korean)
  - inventrix-code/infra/current-code/template.yaml (CloudFormation, cfn-lint valid)
  - inventrix-code/infra/current-code/deploy.sh (package -> S3 -> cfn deploy helper, bash syntax OK)
- **Design**: single EC2 (AL2023, t3.small), SG allows only HTTP 80 from AllowedCidr, IAM instance role (SSM core + bedrock:InvokeModel + artifact S3 read), EIP, S3 artifact delivery, nginx + PM2 running current code, SQLite + local images on instance.
- **Improvements over deploy.sh**: SSM instead of SSH key (no pem, avoids C-1), IAM role instead of access keys, S3 artifact instead of scp.
- **App code**: UNMODIFIED. C-2 (JWT fallback) and C-3 (default seeded creds) intentionally remain in this interim step; resolved later in Backend unit.
- **DEPLOYED**: 2026-08-12T05:45:00Z to account 687074744012 / us-east-1. Verified live (products 24, admin login OK, frontend 200, images 200).
  - Stack: inventrix-interim | InstanceId: i-0b736ca90e6dd0109 | AppUrl: http://100.50.35.170
  - Artifact bucket: inventrix-artifacts-687074744012-us-east-1
  - Access: SSM Session Manager
  - Teardown: `aws cloudformation delete-stack --stack-name inventrix-interim --region us-east-1 --profile default` then empty+delete the artifact bucket
- **Deploy command (repeat/redeploy)**: `cd inventrix-code/infra/current-code && AWS_PROFILE=default AWS_REGION=us-east-1 ./deploy.sh`
- Existing setup_info.txt deployment (us-east-1, i-0e8d86d6cc1bcea4a) left untouched.