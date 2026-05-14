#!/usr/bin/env python3
"""
BitBucket CherryPicker — Native Messaging Host
Receives JSON commands from the Chrome extension and executes git operations.
"""

import sys
import json
import os
import struct
import subprocess
import logging
import tempfile
import shutil
from pathlib import Path

# Log to a file so we can debug without interfering with stdio
log_path = Path.home() / '.cherry_picker_native.log'
logging.basicConfig(
    filename=str(log_path),
    level=logging.DEBUG,
    format='%(asctime)s %(levelname)s %(message)s'
)
log = logging.getLogger(__name__)


# ── Native Messaging Protocol ──────────────────────────────────────────────────

def read_message():
    """Read a length-prefixed JSON message from stdin."""
    raw_len = sys.stdin.buffer.read(4)
    if not raw_len or len(raw_len) < 4:
        return None
    msg_len = struct.unpack('<I', raw_len)[0]
    raw = sys.stdin.buffer.read(msg_len)
    return json.loads(raw.decode('utf-8'))


def send_message(data):
    """Write a length-prefixed JSON message to stdout."""
    encoded = json.dumps(data).encode('utf-8')
    sys.stdout.buffer.write(struct.pack('<I', len(encoded)))
    sys.stdout.buffer.write(encoded)
    sys.stdout.buffer.flush()


# ── Git helpers ────────────────────────────────────────────────────────────────

def run(cmd, cwd=None, capture=True, timeout=120):
    """Run a shell command, raise on failure, return stdout."""
    log.debug('RUN: %s (cwd=%s)', ' '.join(cmd), cwd)
    result = subprocess.run(
        cmd,
        cwd=cwd,
        capture_output=capture,
        text=True,
        timeout=timeout
    )
    log.debug('EXIT %d\nSTDOUT: %s\nSTDERR: %s', result.returncode, result.stdout, result.stderr)
    if result.returncode != 0:
        detail = (result.stderr or result.stdout or '').strip()
        raise RuntimeError(detail or f'Command failed: {" ".join(cmd)}')
    return result.stdout.strip()


def ensure_repo(repo_path: str, clone_url: str) -> Path:
    """Ensure the local repo exists; clone it if it doesn't."""
    path = Path(repo_path).expanduser().resolve()

    if path.exists() and (path / '.git').exists():
        log.info('Repo exists at %s', path)
        return path

    if not clone_url:
        raise RuntimeError(
            f'Repository not found at "{path}" and no clone URL is configured. '
            'Please set a clone URL in extension settings.'
        )

    log.info('Cloning %s → %s', clone_url, path)
    path.parent.mkdir(parents=True, exist_ok=True)
    run(['git', 'clone', clone_url, str(path)])
    return path


def get_local_branches(repo_path: Path) -> list[str]:
    """Return sorted list of local branches."""
    out = run(['git', 'branch', '--format=%(refname:short)'], cwd=repo_path)
    branches = [b.strip().lstrip('* ') for b in out.splitlines() if b.strip()]
    return sorted(set(branches))


def get_remote_branches(repo_path: Path, remote: str = 'origin') -> list[str]:
    """Fetch and return remote branches."""
    try:
        run(['git', 'fetch', remote, '--prune'], cwd=repo_path)
    except Exception as e:
        log.warning('Fetch failed (non-fatal): %s', e)

    out = run(['git', 'branch', '-r', '--format=%(refname:short)'], cwd=repo_path)
    prefix = remote + '/'
    branches = []
    for b in out.splitlines():
        b = b.strip()
        if b.startswith(prefix) and not b.endswith('/HEAD'):
            branches.append(b[len(prefix):])
    return sorted(set(branches))


def get_commits_for_branch(repo_path: Path, source_branch: str, remote: str = 'origin') -> list[str]:
    """
    Get the commits introduced by the source branch compared to its merge-base
    with the default branch. Returns SHAs in chronological order (oldest first).
    """
    # Find default branch
    try:
        default = run(['git', 'symbolic-ref', f'refs/remotes/{remote}/HEAD'], cwd=repo_path)
        default = default.split('/')[-1]
    except Exception:
        default = 'main'

    # Make sure we have the branch locally
    try:
        run(['git', 'fetch', remote, source_branch], cwd=repo_path)
    except Exception:
        pass

    remote_ref = f'{remote}/{source_branch}'
    base_ref = f'{remote}/{default}'

    try:
        merge_base = run(['git', 'merge-base', base_ref, remote_ref], cwd=repo_path)
        commits = run(
            ['git', 'log', '--reverse', '--format=%H', f'{merge_base}..{remote_ref}'],
            cwd=repo_path
        )
        return [c.strip() for c in commits.splitlines() if c.strip()]
    except Exception as e:
        log.warning('Could not compute commit range: %s', e)
        return []


def do_cherry_pick(
    repo_path: Path,
    source_branch: str,
    target_branch: str,
    commits: list[str],
    remote: str = 'origin'
) -> str:
    """
    Cherry-pick commits onto target_branch and push.
    Returns a short log summary.
    """
    log_lines = []

    # Fetch latest
    log_lines.append(f'Fetching {remote}…')
    run(['git', 'fetch', remote], cwd=repo_path)

    # Stash any dirty state
    status = run(['git', 'status', '--porcelain'], cwd=repo_path)
    stashed = False
    if status:
        log_lines.append('Stashing local changes…')
        run(['git', 'stash', 'push', '-m', 'cherry-picker-auto-stash'], cwd=repo_path)
        stashed = True

    try:
        # Checkout target branch, tracking remote
        log_lines.append(f'Checking out {target_branch}…')
        try:
            run(['git', 'checkout', target_branch], cwd=repo_path)
        except RuntimeError:
            # Branch doesn't exist locally — create tracking branch
            run(['git', 'checkout', '-b', target_branch, f'{remote}/{target_branch}'], cwd=repo_path)

        # Pull latest
        log_lines.append(f'Pulling latest {target_branch}…')
        try:
            run(['git', 'pull', remote, target_branch, '--ff-only'], cwd=repo_path)
        except RuntimeError:
            log.warning('FF pull failed, continuing anyway')

        # If no commits were provided, fetch them from the branch
        actual_commits = commits if commits else get_commits_for_branch(repo_path, source_branch, remote)

        if not actual_commits:
            raise RuntimeError(
                f'Could not determine commits to cherry-pick from branch "{source_branch}". '
                'Try opening the Commits tab on the PR page first.'
            )

        log_lines.append(f'Cherry-picking {len(actual_commits)} commit(s)…')
        log.info('Cherry-picking commits: %s', actual_commits)

        # Cherry-pick each commit
        for sha in actual_commits:
            try:
                run(['git', 'cherry-pick', sha], cwd=repo_path)
                log_lines.append(f'  ✓ {sha[:8]}')
            except RuntimeError as e:
                err = str(e)
                # Abort the cherry-pick cleanly
                try:
                    run(['git', 'cherry-pick', '--abort'], cwd=repo_path)
                except Exception:
                    pass

                if 'conflict' in err.lower() or 'CONFLICT' in err:
                    raise RuntimeError(
                        f'CONFLICT picking {sha[:8]} onto {target_branch}:\n{err}'
                    )
                raise RuntimeError(f'Failed at {sha[:8]}:\n{err}')

        # Push
        log_lines.append(f'Pushing to {remote}/{target_branch}…')
        run(['git', 'push', remote, target_branch], cwd=repo_path)
        log_lines.append('✅ Push successful.')

    finally:
        if stashed:
            try:
                run(['git', 'stash', 'pop'], cwd=repo_path)
                log_lines.append('Restored local stash.')
            except Exception as e:
                log_lines.append(f'Warning: could not pop stash: {e}')

    return '\n'.join(log_lines)


# ── Action handlers ────────────────────────────────────────────────────────────

def handle_ping(msg):
    repo_path_str = msg.get('repo_path', '')
    clone_url = msg.get('clone_url', '')

    git_version = run(['git', '--version'])

    repo_status = 'not checked'
    if repo_path_str:
        try:
            path = ensure_repo(repo_path_str, clone_url)
            repo_status = f'OK ({path})'
        except Exception as e:
            repo_status = f'Error: {e}'

    return {'success': True, 'git_version': git_version, 'repo_status': repo_status}


def handle_list_branches(msg):
    repo_path = ensure_repo(msg['repo_path'], msg.get('clone_url', ''))
    remote = msg.get('remote_name', 'origin')

    local = get_local_branches(repo_path)
    remote_branches = get_remote_branches(repo_path, remote)

    # Merge, deduplicate, sort
    all_branches = sorted(set(local) | set(remote_branches))
    return {'success': True, 'branches': all_branches}


def handle_cherry_pick(msg):
    repo_path = ensure_repo(msg['repo_path'], msg.get('clone_url', ''))
    remote = msg.get('remote_name', 'origin')
    source_branch = msg['source_branch']
    target_branch = msg['target_branch']
    commits = msg.get('commits', [])

    log_output = do_cherry_pick(repo_path, source_branch, target_branch, commits, remote)
    return {'success': True, 'log': log_output}


# ── Main loop ─────────────────────────────────────────────────────────────────

def main():
    log.info('Native host started (PID %d)', os.getpid())

    while True:
        try:
            msg = read_message()
            if msg is None:
                log.info('Stdin closed, exiting.')
                break

            log.info('Received: %s', msg.get('action'))
            action = msg.get('action', '')

            if action == 'ping':
                response = handle_ping(msg)
            elif action == 'list_branches':
                response = handle_list_branches(msg)
            elif action == 'cherry_pick':
                response = handle_cherry_pick(msg)
            else:
                response = {'success': False, 'error': f'Unknown action: {action}'}

        except Exception as e:
            log.exception('Unhandled error')
            response = {'success': False, 'error': str(e)}

        send_message(response)


if __name__ == '__main__':
    main()
