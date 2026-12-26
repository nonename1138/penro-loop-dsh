import { PenroLoop, type HostOptions, type Message } from '../src/spi.ts';
import { estimateTextTokens } from '../src/measure.ts';
type Host = Record<string, any>;
type AgentMessage = Host;
export type PiOptions = HostOptions & {
    agentDir?: string;
    storageRoot?: string;
    reserveTokens?: number;
    onCore?: (core: PenroLoop) => void;
};
export declare function publicMessage(message: AgentMessage, id: string): Message;
export declare function deferStaleThreshold(event: Host, receipts: Readonly<Record<string, string>>): boolean;
export declare const overheadMargin: (window: number) => number;
export declare function phantomLengthThreshold(messages: AgentMessage[], window: number, estimate?: typeof estimateTextTokens): boolean;
export declare function createPiExtension(options?: PiOptions): (pi: Host) => void;
declare const _default: (pi: Host) => void;
export default _default;
