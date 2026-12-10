# Network Agent repo: Kentik-era leftovers to remove

The `newrelic-network-agent` repo still holds packaging for Linux packages, a Windows installer and Kubernetes that nothing builds and New Relic doesn't ship. New Relic publishes only the Docker image `newrelic/network-agent`, for linux/amd64 and linux/arm64, built by `cut-prerelease.yml` and promoted by `publish-release.yml`.

| Priority | Leftover | Files | Why it's unused | Proposed action |
|---|---|---|---|---|
| P0 | Pointers to Kentik | `README.md` (Kentik wiki and Discord links, "data to or from Kentik"), `hostsflow/README` (Kentik Labs blog posts) | They send customers to Kentik for help | Point to New Relic's docs |
| P0 | Kentik API flags | `-kentik_email`, `-kentik_plan`, `-api_root` (default `https://api.kentik.com`) in `cmd/network-agent/main.go` | Only for Kentik's API: `pkg/api` uses `-api_root` to create devices through Kentik's v5 API | Remove |
| P1 | Linux .deb and .rpm packages, run as a systemd service | `network-agent-package.yml`, `network-agent.service`, `network-agent@.service`, `scripts/post-install`, `config/network-agent.env.sample` | Their build workflows (`create-release.yml`, `publish-packages.yml`) were removed in `24f46df` (2026-09-21), which renamed the package spec instead of deleting it | Remove |
| P1 | Windows installer: an MSI that installs a Windows service for SNMP or flow | `network-agent.wxs`, the `windows` target in `Makefile`, `pkg/inputs/snmp/snmp_windows.go` | Kentik stopped building the MSI in `fa13592` (2024-09-09, "no one uses it") and left the file behind; New Relic's network monitoring docs don't mention Windows | Remove |
| P1 | Kubernetes examples | `deployment/kubernetes/` (3 files, added in 2022) | Single pods (one example adds a discovery pod), with no scaling or failover; not in New Relic's docs | Remove, or label them unsupported examples |

Checked against the agent repo at `ceead53` (2026-12-03) and New Relic's docs on 2026-12-09.
