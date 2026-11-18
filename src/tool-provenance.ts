import {isBuiltinDeclaration} from './tool-dialects.ts';
import type {Harness,Json,RecordValue} from './types.ts';

export function declarationIsNative(harness: Harness, declaration: RecordValue): boolean {
  return isBuiltinDeclaration(harness,declaration);
}

/** Active tool declarations are small registry state, independent of history size. */
export class ToolProvenanceCollector {
  private readonly declarations = new Map<string,RecordValue>();

  constructor(private readonly harness: Harness, header: RecordValue) {
    this.add(header.tools);
  }

  private add(value: Json | undefined): void {
    if (!Array.isArray(value)) return;
    for (const item of value) if (item && typeof item==='object' && !Array.isArray(item)) {
      const declaration=item as RecordValue;
      if (typeof declaration.name==='string') this.declarations.set(declaration.name,declaration);
    }
  }

  visit(message: Json): void {
    if (!message || typeof message!=='object' || Array.isArray(message) || message.role!=='system') return;
    this.add(message.toolsAdded);
    if (Array.isArray(message.toolsRemoved)) for (const name of message.toolsRemoved) this.declarations.delete(String(name));
  }

  finish(explicit: Json | undefined): Json | undefined {
    if (explicit !== undefined) return explicit;
    if (!this.declarations.size) return undefined;
    const builtins: string[]=[];
    const custom: string[]=[];
    for (const declaration of this.declarations.values()) {
      (declarationIsNative(this.harness,declaration)?builtins:custom).push(String(declaration.name));
    }
    return {version:1,harness:this.harness,provenance:'schema-inferred',builtins,custom};
  }
}
