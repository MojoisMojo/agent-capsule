import {antigravitySessionFiles} from '../harnesses/antigravity/files.ts';
import type {Harness} from '../harnesses/catalog.ts';
import {dshSessionFiles} from '../harnesses/dsh/files.ts';
import {piSessionFiles} from '../harnesses/pi/files.ts';
import {claudeSessionFiles,codexSessionFiles} from '../harnesses/session-files.ts';
import type {SessionFiles} from '../harnesses/types.ts';
import type {historyReaders} from './clients.ts';

// Only readers shared with migration use Harness homes. History owns selection and order.
type NativeReader=typeof historyReaders[number] & Harness;
export const nativeFileReaders:Record<NativeReader,SessionFiles>={
  pi:piSessionFiles,
  dsh:dshSessionFiles,
  codex:codexSessionFiles,
  claude:claudeSessionFiles,
  antigravity:antigravitySessionFiles,
};
