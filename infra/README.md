# Infrastructure scaffold

`infra/` contains documentation-only destinations for future Terraform, Kubernetes, Helm, and Istio work. No cloud provider, region, storage service, account, cluster, or production secret has been selected or created.

There is deliberately no active provider-specific deployment manifest. The earlier Render staging draft was removed because Render has not been selected. This repository change creates no cloud resources and authorizes no deployment.

Before introducing executable infrastructure, require a provider decision/ADR, a least-privilege identity and secret plan, data-residency and cost review, migration and rollback plan, tested backup/restore, health/observability plan, and explicit release approval. Finance remains isolated; real-money processing remains on HOLD until J42 and the professional/legal gates are closed.

`CODEOWNERS` routes review requests for this directory, but GitHub enforces those reviews only if the owner enables the corresponding branch-protection rules.
