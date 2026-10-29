#!/usr/bin/env python3
"""FeedPlug local Hermes launcher: snapshot, local-only profile, macOS sandbox."""
import argparse, fcntl, io, json, os, pathlib, subprocess, tarfile

ROOT = pathlib.Path(__file__).resolve().parents[2]
HOME = pathlib.Path.home()
PROFILE = HOME / '.hermes-feedplug'
WORK = PROFILE / 'workspace'
HERMES = HOME / '.local/bin/hermes'


def run(*args, **kw):
    return subprocess.check_output(args, text=True, **kw).strip()


def prepare():
    PROFILE.mkdir(mode=0o700, exist_ok=True)
    if not WORK.exists():
        sha = run('git', '-C', str(ROOT), 'rev-parse', 'HEAD')
        archive = subprocess.check_output(['git', '-C', str(ROOT), 'archive', sha])
        WORK.mkdir()
        with tarfile.open(fileobj=io.BytesIO(archive)) as tar:
            for member in tar:
                path = pathlib.PurePosixPath(member.name)
                # No symlinks, environment files, credentials, or key material.
                if not member.isfile() or path.is_absolute() or '..' in path.parts:
                    continue
                if any(p.startswith('.env') for p in path.parts) or path.suffix in ('.pem', '.key', '.p12') or any(x in member.name.lower() for x in ('service-account', 'credentials', 'terraform.tfstate')):
                    continue
                dst = WORK / member.name
                dst.parent.mkdir(parents=True, exist_ok=True)
                dst.write_bytes(tar.extractfile(member).read())
        run('git', 'init', '-b', 'qwen-local', str(WORK))
        run('git', '-C', str(WORK), 'add', '.')
        run('git', '-C', str(WORK), '-c', 'user.name=FeedPlug QA', '-c', 'user.email=qa@example.test', 'commit', '-m', 'Local snapshot '+sha)
        (PROFILE / 'base-commit.txt').write_text(sha+'\n')
    for name in ('AGENTS.md', 'REPRISE.md'):
        target = WORK / name
        if not target.exists():
            target.write_text((ROOT / 'scripts/local-agent' / name).read_text())
    config = PROFILE / 'config.yaml'
    if not config.exists():
        config.write_text('''model:
  default: qwen3.8:27b
  provider: custom
  base_url: http://127.0.0.1:11434/v1
  api_key: no-key
  context_length: 64000
  ollama_num_ctx: 64000
agent:
  max_turns: 12
  reasoning_effort: low
terminal:
  backend: local
  cwd: "."
platform_toolsets:
  cli: [terminal, file]
fallback_providers: []
memory:
  memory_enabled: false
  user_profile_enabled: false
skills:
  creation_nudge_interval: 0
compression:
  enabled: true
''')
        config.chmod(0o600)
    # sandbox-exec is enforced by macOS for Hermes and all child processes.
    quote = lambda p: json.dumps(str(p))
    policy = ['(version 1)', '(allow default)', '(deny network*)',
              '(allow network-outbound (remote ip "localhost:*"))',
              '(allow network-bind (local ip "localhost:*"))',
              '(allow network-inbound (local ip "localhost:*"))',
              '(allow network* (local unix-socket (subpath '+quote(PROFILE)+')) (remote unix-socket (subpath '+quote(PROFILE)+')))',
              '(deny file-write*)',
              '(allow file-write* (subpath '+quote(PROFILE)+') (subpath "/private/tmp") (subpath '+quote(os.environ.get('TMPDIR','/private/tmp'))+') (literal "/dev/null") (literal "/dev/tty"))']
    for denied in (ROOT, HOME/'.ssh', HOME/'.aws', HOME/'.config/gcloud', HOME/'.codex'):
        policy.append('(deny file-read* (subpath '+quote(denied)+'))')
    (PROFILE / 'sandbox.sb').write_text('\n'.join(policy)+'\n')
    return WORK


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--prepare', action='store_true')
    parser.add_argument('--query-file', type=pathlib.Path)
    parser.add_argument('--resume', action='store_true')
    parser.add_argument('--diff', action='store_true')
    args = parser.parse_args()
    PROFILE.mkdir(mode=0o700, exist_ok=True)
    lock = (PROFILE/'launcher.lock').open('a')
    try:
        fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
    except BlockingIOError:
        raise SystemExit('Une session FeedPlug Qwen est déjà lancée. Ferme-la avant de continuer.')
    work = prepare()
    if args.prepare:
        print(work); return
    if args.diff:
        subprocess.run(['git','-C',str(work),'status','--short'],check=True)
        subprocess.run(['git','-C',str(work),'diff','HEAD'],check=True); return
    if not HERMES.is_file() or not pathlib.Path('/usr/bin/sandbox-exec').is_file():
        raise SystemExit('Hermes ou sandbox-exec absent : lancement annulé.')
    env = {k: os.environ[k] for k in ('HOME','USER','LOGNAME','TERM','LANG','TMPDIR') if k in os.environ}
    env.update(PATH=f'{HOME}/.local/bin:/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin:/usr/sbin:/sbin', HERMES_HOME=str(PROFILE), XDG_STATE_HOME=str(PROFILE/'state'), HERMES_API_TIMEOUT='600')
    cmd = ['/usr/bin/sandbox-exec','-f',str(PROFILE/'sandbox.sb'),str(HERMES),'chat','--cli', '--provider','custom','--base-url','http://127.0.0.1:11434/v1','--model','qwen3.8:27b','--toolsets','terminal,file','--max-turns','12']
    if args.query_file:
        query = PROFILE/'task.txt'
        query.write_text(args.query_file.resolve().read_text())
        cmd += ['--query-file',str(query),'--oneshot','--run-budget','600']
    if args.resume:
        cmd += ['--continue']
    raise SystemExit(subprocess.call(cmd,cwd=work,env=env))

if __name__=='__main__': main()
