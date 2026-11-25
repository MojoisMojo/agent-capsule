/**
 * Portable DSH literal edit semantics from fs-local/fsio.ts at 39163dd.
 * Copyright (c) 2026 DeepSeek. MIT License.
 *
 * Permission is hereby granted, free of charge, to any person obtaining a copy
 * of this software and associated documentation files (the "Software"), to deal
 * in the Software without restriction, including without limitation the rights
 * to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
 * copies of the Software, and to permit persons to whom the Software is
 * furnished to do so, subject to the following conditions:
 * The above copyright notice and this permission notice shall be included in all
 * copies or substantial portions of the Software.
 * THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
 * IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
 * FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
 * AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
 * LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
 * OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
 * SOFTWARE.
 */
export const DSH_EDIT_PROGRAM = `
/**
 * Portable DSH literal edit semantics from fs-local/fsio.ts at 39163dd.
 * Copyright (c) 2026 DeepSeek. MIT License.
 *
 * Permission is hereby granted, free of charge, to any person obtaining a copy
 * of this software and associated documentation files (the "Software"), to deal
 * in the Software without restriction, including without limitation the rights
 * to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
 * copies of the Software, and to permit persons to whom the Software is
 * furnished to do so, subject to the following conditions:
 * The above copyright notice and this permission notice shall be included in all
 * copies or substantial portions of the Software.
 * THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
 * IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
 * FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
 * AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
 * LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
 * OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
 * SOFTWARE.
 */
const fs = require('node:fs');
const path = require('node:path');
const {randomUUID} = require('node:crypto');
const input = JSON.parse(process.argv[1]);
const file = fs.realpathSync(input.path);
const descriptor = fs.openSync(file, 'r');
let temporary;
try {
    const before = fs.fstatSync(descriptor, {bigint:true});
    if (!before.isFile()) throw new Error('FS_NOT_REGULAR_FILE');
    const bytes = fs.readFileSync(descriptor);
    if (bytes.includes(0)) throw new Error('FS_NOT_TEXT');
    const raw = new TextDecoder('utf-8', {fatal:true}).decode(bytes);
    const sample = raw.slice(0,4096);
    const crlfCount = sample.split('\\r\\n').length - 1;
    const lfCount = sample.split('\\n').length - 1 - crlfCount;
    const useCrlf = crlfCount > lfCount;
    const normalize = text => text.replaceAll('\\r\\n','\\n');
    let edited = normalize(raw);
    for (const change of input.edits ?? [input]) {
        const oldText = normalize(change.old_string);
        const newText = normalize(change.new_string);
        if (!oldText.length) throw new Error('FS_EDIT_NOT_FOUND');
        let count = 0;
        for (let cursor=0;;) {
            const found = edited.indexOf(oldText,cursor);
            if (found<0) break;
            count++;
            cursor=found+oldText.length;
        }
        if (!count) throw new Error('FS_EDIT_NOT_FOUND');
        if (!change.replace_all && count>1) throw new Error('FS_AMBIGUOUS_EDIT');
        edited = edited.split(oldText).join(newText);
    }
    const output = useCrlf ? normalize(edited).split('\\n').join('\\r\\n') : edited;
    temporary = path.join(path.dirname(file), '.agent-go-edit-' + randomUUID() + '.tmp');
    fs.writeFileSync(temporary,output,{flag:'wx',mode:Number(before.mode & 511n)});
    fs.chmodSync(temporary,Number(before.mode & 511n));
    const current = fs.statSync(file,{bigint:true});
    const after = fs.fstatSync(descriptor,{bigint:true});
    for (const key of ['dev','ino','size','mtimeNs','ctimeNs']) {
        if (before[key]!==current[key] || before[key]!==after[key]) throw new Error('Edit source changed concurrently');
    }
    fs.renameSync(temporary,file);
    temporary=undefined;
    process.stdout.write('Applied imported DSH literal replacement.\\n');
} finally {
    fs.closeSync(descriptor);
    if (temporary!==undefined) fs.rmSync(temporary,{force:true});
}
`;
