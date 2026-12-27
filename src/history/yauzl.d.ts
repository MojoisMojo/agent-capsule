// The promise and async iterator APIs in yauzl 3.4.
declare module 'yauzl' {
  export interface Entry {
    fileName:string;
    externalFileAttributes:number;
    uncompressedSize:number;
    crc32:number;
    isEncrypted():boolean;
  }
  export interface ZipFile {
    entryCount:number;
    eachEntry():AsyncIterable<Entry>;
    openReadStreamPromise(entry:Entry):Promise<import('node:stream').Readable>;
    close():void;
  }
  export function openPromise(path:string,options:{autoClose:boolean}):Promise<ZipFile>;
  export function fromBufferPromise(data:Buffer,options:{autoClose:boolean}):Promise<ZipFile>;
}
