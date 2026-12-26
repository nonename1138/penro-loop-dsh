import { basename, posix } from 'node:path';
const toPosix = (p) => p.replaceAll('\\', '/');
export function failedCalls(messages) {
    const failed = new Set();
    for (const message of messages) {
        if (message.isError) {
            if (message.resultFor)
                failed.add(message.resultFor);
            for (const id of Object.keys(message.resultContents ?? {}))
                failed.add(id);
        }
        for (const [id, error] of Object.entries(message.resultErrors ?? {}))
            if (error)
                failed.add(id);
    }
    return failed;
}
const nonReadTools = new Set([
    'write', 'write_file', 'edit', 'edit_file', 'replace_file', 'delete', 'delete_file',
    'remove', 'rm', 'mv', 'move', 'mkdir',
]);
const shells = new Set(['bash', 'sh', 'shell', 'zsh', 'exec', 'exec_command', 'run_command']);
const nonReadCommands = new Set([
    ':', 'echo', 'printf', 'tee', 'ls', 'll', 'la', 'dir', 'rm', 'rmdir', 'mv', 'cp', 'touch', 'stat',
    'mkdir', 'chmod', 'chown', 'ln', 'test', '[', '[[', 'true', 'false', 'cd', 'pwd', 'export',
    'unset', 'basename', 'dirname', 'realpath', 'readlink', 'find', 'git',
]);
const optionValues = {
    head: ['-n', '-c', '--lines', '--bytes'],
    tail: ['-n', '-c', '--lines', '--bytes'],
    cut: ['-d', '-f', '-b', '-c', '--delimiter', '--fields', '--bytes', '--characters'],
    grep: ['-A', '-B', '-C', '-m', '--include', '--exclude'],
    rg: ['-A', '-B', '-C', '-m', '-g', '--glob', '-t', '--type'],
    awk: ['-F', '-v'],
    jq: ['-L'],
};
// Take only input operands. A grep pattern, sed program or output destination may itself name an archive.
function inputs([command, ...args]) {
    if (!command)
        return [];
    const tool = basename(command);
    if (nonReadCommands.has(tool) || tool.includes('='))
        return [];
    const takesProgram = ['grep', 'rg', 'sed', 'awk', 'jq'].includes(tool);
    let needsProgram = takesProgram;
    let options = true;
    const files = [];
    for (let i = 0; i < args.length; i++) {
        const arg = args[i];
        if (options && arg === '--') {
            options = false;
        }
        else if (options && arg.startsWith('-') && arg !== '-') {
            if (tool === 'sed' && (/^-[^-]*i/.test(arg) || arg.startsWith('--in-place')))
                return [];
            if (tool === 'rg' && (arg === '--files' || arg === '--type-list'))
                return [];
            if (takesProgram && /^(-[ef]|--(regexp|expression|file)(=|$))/.test(arg)) {
                if (/^(-[ef]|--(regexp|expression|file))$/.test(arg))
                    i++;
                needsProgram = false;
            }
            else if (tool === 'jq' && ['--arg', '--argjson'].includes(arg))
                i += 2;
            else if (Object.hasOwn(optionValues, tool) && optionValues[tool].includes(arg))
                i++;
            else if (!takesProgram && arg.includes('='))
                files.push(arg.slice(arg.indexOf('=') + 1));
        }
        else if (needsProgram)
            needsProgram = false;
        else
            files.push(arg);
    }
    return files;
}
function commandArgs(words) {
    const assignment = /^[A-Za-z_][A-Za-z0-9_]*=/;
    let start = 0;
    while (start < words.length) {
        while (assignment.test(words[start]))
            start++;
        const name = words[start] ? basename(words[start]) : '';
        if (name === 'env') {
            start++;
            while (words[start] && words[start].startsWith('-'))
                start++;
            continue;
        }
        if (name === 'command') {
            start++;
            while (words[start] && words[start].startsWith('-')) {
                if (words[start] === '--') {
                    start++;
                    break;
                }
                start++;
            }
            continue;
        }
        break;
    }
    return words.slice(start);
}
// A heredoc belongs to the command that declares it, even in a pipeline.
function heredoc(command, start, delimiter, stripTabs) {
    let line = start;
    while (line < command.length) {
        const newline = command.indexOf('\n', line);
        const end = newline < 0 ? command.length : newline;
        const text = command.slice(line, end);
        if ((stripTabs ? text.replace(/^\t+/, '') : text) === delimiter)
            return { body: command.slice(start, line), end };
        line = end + 1;
    }
    return { body: command.slice(start), end: command.length };
}
// Tokenize literal commands only. Quoted operators stay in their word. Never evaluate shell input.
function shellInputs(command, windowsPaths) {
    const files = [];
    let args = [];
    let redirected;
    let heredocEnd = -1;
    let word;
    let quotedWord = false;
    let quote = '';
    let redirect = '';
    let i = 0;
    const finishWord = () => {
        if (word !== undefined && (redirect === '<<' || redirect === '<<-')) {
            const start = (heredocEnd >= 0 ? heredocEnd : command.indexOf('\n', i)) + 1;
            if (start > 0) {
                const doc = heredoc(command, start, word, redirect === '<<-');
                redirected = doc.body;
                heredocEnd = doc.end;
            }
        }
        if (word !== undefined && !redirect)
            args.push(word);
        if (word !== undefined && redirect === '<')
            redirected = word;
        if (word !== undefined)
            redirect = '';
        word = undefined;
        quotedWord = false;
    };
    let skip = false;
    let success;
    const finishCommand = (operator) => {
        finishWord();
        if (operator === '\n' && heredocEnd >= 0) {
            i = heredocEnd;
            heredocEnd = -1;
        }
        if (redirected)
            args.push('--', redirected);
        if (!skip) {
            const resolved = commandArgs(args);
            files.push(...inputs(resolved));
            success = resolved[0] === 'false' ? false : ['true', ':', 'echo'].includes(resolved[0]) ? true : undefined;
        }
        skip = (operator === '&&' && success === false) || (operator === '||' && success === true);
        args = [];
        redirected = undefined;
        redirect = '';
    };
    for (; i <= command.length; i++) {
        const c = command[i] ?? '\n';
        // Windows hosts supply native paths even in bash arguments and inline scripts.
        // Keep their separators, but still consume escaped quotes, operators and newlines.
        const separator = windowsPaths && c === '\\' && /[^\s\\"'`$;&|<>]/.test(command[i + 1] ?? '');
        if (c === '\\' && quote !== "'" && !separator) {
            if (++i >= command.length)
                return files;
            if (command[i] !== '\n') {
                quotedWord = true;
                word = (word ?? '') + command[i];
            }
        }
        else if (quote) {
            if (c === quote)
                quote = '';
            else
                word = (word ?? '') + c;
        }
        else if (c === '"' || c === "'") {
            quote = c;
            quotedWord = true;
            word ??= '';
        }
        else if (c === '#' && word === undefined) {
            while (i < command.length && command[i] !== '\n')
                i++;
            finishCommand('\n');
        }
        else if (c === '&' && command[i + 1] === '>') {
            finishWord();
            redirect = '>';
            i += command[i + 2] === '>' ? 2 : 1;
        }
        else if (c === '>' || c === '<') {
            // An adjacent descriptor belongs to the redirection, not the command's operands.
            if (!quotedWord && word && /^\d+$/.test(word))
                word = undefined;
            finishWord();
            if (c === '<' && command[i + 1] === '<') {
                redirect = command[i + 2] === '<' ? '<<<' : command[i + 2] === '-' ? '<<-' : '<<';
                i += redirect.length - 1;
            }
            else if (command[i + 1] === '&') {
                redirect = c + '&';
                i++;
            }
            else
                redirect = c;
        }
        else if (';&|\n'.includes(c)) {
            const double = (c === '&' || c === '|') && command[i + 1] === c;
            finishCommand(double ? c + c : c);
            if (double)
                i++;
        }
        else if (/\s/.test(c))
            finishWord();
        else
            word = (word ?? '') + c;
    }
    return files;
}
const directReads = new Set(['read', 'read_file', 'read_lines', 'view', 'view_file', 'grep', 'rg', 'search']);
export function isDirectRead(tool) {
    return directReads.has(tool);
}
// Match the Windows drive designator, not case-sensitive directory/file names.
function archiveOperand(raw, windows) {
    const path = toPosix(raw).replace(/^@/, '');
    return windows && /^[a-z]:\//.test(path) ? path[0].toUpperCase() + path.slice(1) : path;
}
function pathTokens(path, root, windows) {
    const delimiters = /[\s"'\x60()[\]{},;=<>|&]+/;
    if (!root || !delimiters.test(root))
        return path.split(delimiters);
    // A literal operand may itself contain quote characters or spaces in the root.
    if (archiveOperand(path, windows).startsWith(root + '/'))
        return [path];
    return path.split(/["'\x60]/).flatMap(part => {
        return archiveOperand(part, windows).startsWith(root + '/') ? [part] : part.split(delimiters);
    });
}
export function readTargets(tool, raw, root) {
    let args;
    try {
        args = JSON.parse(raw);
    }
    catch {
        return [];
    }
    if (!args || typeof args !== 'object')
        return [];
    if (tool === 'penro_context')
        return args.action === 'read' ? ['history.txt'] : [];
    if (nonReadTools.has(tool))
        return [];
    const windowsPaths = !!root && /^(?:[A-Za-z]:[\\/]|\\\\)/.test(root);
    const paths = [];
    if (shells.has(tool)) {
        const command = args.command ?? args.cmd;
        if (typeof command !== 'string')
            return [];
        paths.push(...shellInputs(command, windowsPaths));
    }
    else {
        // Custom tools may nest paths or use their own argument names.
        for (const [key, value] of Object.entries(args)) {
            if (['search', 'grep', 'rg'].includes(tool) && ['query', 'pattern', 'regexp'].includes(key))
                continue;
            paths.push(value);
        }
    }
    const normRoot = root ? posix.normalize(archiveOperand(root, windowsPaths)).replace(/\/$/, '') : undefined;
    const ownSession = normRoot ? posix.basename(normRoot) : undefined;
    const targets = [];
    for (const path of paths) {
        if (path && typeof path === 'object') {
            for (const value of Object.values(path))
                paths.push(value);
            continue;
        }
        if (typeof path !== 'string' || !path)
            continue;
        for (const rawToken of pathTokens(path, normRoot, windowsPaths)) {
            const operand = archiveOperand(rawToken, windowsPaths);
            if (!operand.includes('.penro/') && !operand.includes('tool-out/') && (!normRoot || !operand.includes(normRoot)))
                continue;
            let full = posix.normalize(operand);
            if (normRoot && full.startsWith(normRoot + '/'))
                full = '.penro/' + full.slice(normRoot.length + 1);
            else if (windowsPaths && /^(?:[A-Za-z]:)?\//.test(full))
                continue;
            let offload = null;
            if (normRoot) {
                offload = full.match(/^(?:\.penro\/)?(tool-out\/[^/]+)$/);
                if (!offload && ownSession) {
                    const prefix = `.penro/${ownSession}/`;
                    if (full.startsWith(prefix))
                        offload = full.slice(prefix.length).match(/^(tool-out\/[^/]+)$/);
                }
            }
            else {
                offload = full.match(/(?:^|\/)(tool-out\/[^/]+)$/);
            }
            const archive = full.match(/(?:^|\/)\.penro\/(?:[^/]+\/)?(history\.txt|catalog(?:\/.*)?)$/);
            if (offload)
                targets.push(offload[1]);
            else if (archive)
                targets.push(archive[1]);
        }
    }
    return targets;
}
