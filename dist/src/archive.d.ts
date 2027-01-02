/*! Modified in the independent DSH Desktop edition (v1.2.0). See NOTICE and docs/MODIFICATIONS.md. */
import { type Preset } from './presets.ts';
import type { Node as Group } from './messages.ts';
export declare function cue(group: Group): string;
export declare function anchorOf(group: Group): string;
import type { Runtime } from './runtime.ts';
export declare function bindArchive(root: string, workspace: string, link?: boolean): string;
export type Replacement = {
    start_id: string;
    end_id?: string | null;
    text: string | null;
    override?: boolean | null;
    correction?: boolean | null;
};
/** Rebind a selected summary to this archive rather than returning its parent paths. */
export declare function localizeEvidence(core: Runtime, prefix: string, groups: Group[]): Group[];
export declare function replaceRanges(core: Runtime, prefix: string, changes: Replacement[], callId: string | undefined, measure: (chosen: Group[], text: string | null) => void, preset?: Preset): {
    messages: Group[];
    commit: string;
    changes: import("./messages.ts").Edit[];
};
