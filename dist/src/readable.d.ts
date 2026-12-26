import type { Runtime } from './runtime.ts';
type Original = {
    id: string;
    revision: string;
    first_line: number;
    last_line: number;
    complete: boolean;
};
/** Append a readable projection once per complete revision, without per-message files. */
export declare function refreshOrganization(core: Runtime): Original[];
export {};
