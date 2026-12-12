# Deployment model

See **[WORKFLOW.md](./WORKFLOW.md)** for the segmented canary → promote process (school app vs platform console).

> **Operating a deploy?** Read **[DEPLOY-RUNBOOK.md](./DEPLOY-RUNBOOK.md)** first. It has the exact step-by-step path, what every CI check means, how to read a failure, branch rules, and recovery procedures. This page describes the model; the runbook describes what to do.

## Image publishing

**Publish Docker Images** builds and pushes `ghcr.io/amalgamate/zawadi-frontend`, `zawadi-backend`, and `zawadi-console` with tags `latest` and `sha-<commit>`.

Deployments are manual-only. Pushing to `main` can publish images, but it does not deploy schools automatically.

## Manual school deployment

Use the **Promote Release** workflow (`workflow_dispatch`):

| Input | Description |
|-------|-------------|
| `school_slug` | Typed school slug, alias, compose project, or domain prefix. Examples: `demo`, `lions-complex`, `zawadi-junior` |
| `environment` | Typed environment such as `demo`, `pilot`, or `production` |
| `branch` | Branch whose `sha-<commit>` image tag should be deployed. **Must be `main` for `production`.** |

> **Production deploys always come from `main`.** The validator rejects any other branch when `environment=production`. If you want to try a branch out first, deploy it to the demo canary (`school_slug=demo`, `environment=demo`) — that is what it is for.

Why this is enforced rather than left to discipline: deploying a feature branch to production leaves `main` behind whatever is actually running, so the *next* deploy from `main` silently rolls the site backwards to older code. It also skips the review that merging into `main` implies.

To ship: merge into `main` → wait for **Publish Docker Images** to build `sha-<commit>` → run this workflow with `branch=main`.

The workflow runs `scripts/validate-deployment-target.js` before SSH deployment. Validation checks `deploy/instances.manifest.json` and stops immediately if:

- the school slug is unknown,
- the school is inactive,
- deployment is disabled for the school,
- the requested environment does not match the target manifest entry,
- `environment=production` and `branch` is not `main`.

The workflow prints the matched school name, domain, server/container name, environment, branch, commit, and image tag before deployment. It then deploys only the matched school ID using `DEPLOY_TARGET=school`.

### GitHub Environments (approval gates)

Configure these in **Settings → Environments** with required reviewers where noted:

| Environment | Used for |
|-------------|----------|
| `deploy-demo` | Demo/canary deployment through Promote Release (`school_slug=demo`, `environment=demo`) |
| `deploy-pilot` | Pilot schools (`tier: "pilot"` in manifest) |
| `deploy-production-school` | Single school promote |

### Per-instance pipeline

Each target runs in isolation (own compose project, `.env`, database volume):

1. Verify target configuration  
2. PostgreSQL backup → `/srv/zawadi/backups/<instance-id>/<timestamp>/`  
3. Pull pinned frontend/backend images  
4. `npx prisma migrate deploy`  
5. Recreate backend + frontend containers  
6. HTTP health check on `/api/health`  
7. Job summary reports success or failure  

## Instance manifest

Edit `deploy/instances.manifest.json`:

```json
{
  "id": "merti-cs",
  "label": "Merti Complex School",
  "tier": "production",
  "active": true,
  "deployment_allowed": true,
  "kind": "stack",
  "compose_project": "zawadi-merti-cs",
  "env_file": "/srv/zawadi/apps/env/.zawadi-merti-cs.env"
}
```

- `active: false` blocks deployment.
- `deployment_allowed: false` blocks deployment.
- `aliases` can be used for operator-friendly typed slugs, for example `lions-complex` for a manifest ID such as `lionscomplex`.
- **demo** — `kind: "stack"` uses `zawadi-demoschool` with its own env file, DB volume, ports, and nginx route. It must not share the `zawadijrn` production stack.

Set `ALLOW_PUBLIC_REGISTRATION` is unrelated; for deploys set secrets `DEPLOY_HOST`, `DEPLOY_USER`, `DEPLOY_SSH_KEY`.

## Server-side manual run

```bash
export DEPLOY_TARGET=school
export IMAGE_TAG=sha-<commit>
export SCHOOL_ID=merti-cs
export MANIFEST_PATH=/srv/zawadi/apps/deploy/instances.manifest.json
bash /srv/zawadi/apps/deploy/deploy-release.sh

# Platform console only (no school stacks)
export DEPLOY_CONSOLE_ONLY=true
export IMAGE_TAG=sha-<commit>
bash /srv/zawadi/apps/deploy/deploy-release.sh
```
