#!/usr/bin/env bash
set -euo pipefail

task_root=$(CDPATH= cd -- "$(dirname -- "$0")/.." && pwd)
repository=cellocodingryan/waddell_sound_and_lights
command -v gh >/dev/null || { echo 'Install GitHub CLI, then run gh auth login -h github.com.' >&2; exit 1; }
gh api --hostname github.com user --jq .login >/dev/null 2>&1 || {
  echo 'GitHub authentication is required. Run: gh auth login -h github.com' >&2
  exit 1
}

while IFS='|' read -r issue branch base title; do
  existing=$(gh pr list --repo "$repository" --head "$branch" --state all --json url --jq '.[0].url // empty')
  if [[ -n "$existing" ]]; then
    echo "$existing"
    continue
  fi
  gh pr create --repo "$repository" --base "$base" --head "$branch" \
    --title "$title" --body-file "$task_root/docs/issue-prs/$issue.md"
done <<'PRS'
42|fix/issue-42-master-permissions|main|Restrict business settings and show management to the master user
40|feat/issue-40-saved-quotes|fix/issue-42-master-permissions|Save draft quotes before starting background generation
43|feat/issue-43-about-management|fix/issue-42-master-permissions|Manage About content and existing event photographs from marketing
41|feat/issue-41-resource-center|feat/issue-43-about-management|Turn Learn into an editable resource center with reviewed AI drafts
46|feat/issue-46-service-event-pages|feat/issue-41-resource-center|Add managed service and event landing pages with grouped navigation
44|feat/issue-44-prospect-tracking|fix/issue-42-master-permissions|Add prospect management, communication history and follow-up reminders
45|feat/issue-45-email-campaigns|feat/issue-44-prospect-tracking|Add approved email campaigns with durable scheduling and suppression
PRS
