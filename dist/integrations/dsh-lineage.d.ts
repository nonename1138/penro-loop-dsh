import { type Message } from '../src/messages.ts';
type Host = Record<string, any>;
type Translate = (message: Host, id?: string) => Message | undefined;
/** The owner is only a locator. A matching receipt and file digest are required. */
export declare function outputHint(directory: string, file: string): string;
export declare function rememberOutput(directory: string, callId: string, file: string, preview: string): void;
/** Bind the immutable DSH result to the file the adapter actually published. */
export declare function bindOutput(directory: string, event: Host): void;
/** Run once before constructing the session's PenroLoop. Handles both a DSH
 * fork and restoring a session after reinstall without a local journal. */
export declare function prepareInheritance(session: Host, directory: string, translate: Translate): void;
export {};
