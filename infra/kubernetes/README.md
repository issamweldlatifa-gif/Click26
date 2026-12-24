# Kubernetes scaffold

Kubernetes is an **adopted, provider-neutral architecture target** under [ADR-009](../../docs/architecture/ADR-009.md). This directory currently contains documentation only: no manifests, namespaces, cluster credentials, cluster, or deployment exist.

Use the provider-neutral [infrastructure plan](../PLAN.md) as the design checklist. A separate hosting/implementation decision must determine the provider or distribution, network and identity controls, cost, data location, security review, rollout and rollback, and tested recovery. Architecture approval is not deployment approval.
