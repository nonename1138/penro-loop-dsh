"""Run the offline DSH check with Desktop's ASAR-aware Node runtime."""

import os
from pathlib import Path
import subprocess
import sys
import tempfile


def main() -> int:
    executable = os.environ.get('DSH_NODE_EXECUTABLE')
    install = os.environ.get('DSH_INSTALL_DIR')
    if not executable or not install:
        sys.exit('Run this check from DSH Desktop with DSH_NODE_EXECUTABLE and DSH_INSTALL_DIR set.')
    script = Path(__file__).resolve().with_name('check-dsh.mjs')
    # A private cwd and allowlist keep the session store, archives and any
    # environment-derived defaults independent of the caller's real profile.
    with tempfile.TemporaryDirectory(prefix='penro-desktop-') as temp:
        env = {key: os.environ[key] for key in ('PATH', 'SYSTEMROOT', 'WINDIR', 'COMSPEC', 'PATHEXT')
               if key in os.environ}
        env.update(ELECTRON_RUN_AS_NODE='1', DSH_INSTALL_DIR=install,
                   DSH_HOME=temp, DSH_PROFILE_DIR=temp, USERPROFILE=temp,
                   HOME=temp, TEMP=temp, TMP=temp, TMPDIR=temp)
        result = subprocess.run([executable, str(script)], cwd=temp, env=env,
                                capture_output=True, encoding='utf-8', errors='replace', timeout=90)
        sys.stdout.write(result.stdout)
        sys.stderr.write(result.stderr)
        return result.returncode


if __name__ == '__main__':
    sys.exit(main())
