import {createHash} from 'node:crypto';
import {canonical} from '../object-format.ts';
import type {Json,RecordValue} from '../types.ts';
export const identity = (value: unknown) => createHash('sha256').update(canonical(value)).digest('hex').slice(0, 32);
export const blocks = (value: Json): RecordValue[] => typeof value === 'string' ? [{ type: 'text', text: value }] : value as RecordValue[];

