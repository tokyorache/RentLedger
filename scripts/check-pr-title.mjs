// Conventional Commits PR title: feat(scope): summary
// PR title becomes the squash commit message on main.
const title = process.env.PR_TITLE || '';
const re = /^(feat|fix|docs|style|refactor|perf|test|build|ci|chore|revert)(\([^)]+\))?!?: \S/;
if (!re.test(title)) {
  console.error('PR title must match Conventional Commits, e.g. "fix(sessions): короткое описание".');
  console.error('Got: ' + (title || '<empty>'));
  process.exit(1);
}
console.log('PR title OK: ' + title);
