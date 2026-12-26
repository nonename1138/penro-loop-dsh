export function withContextInstructions(system, instructions) {
    return system ? `${system}\n\n${instructions}` : instructions;
}
export function summaryMessage(node) {
    const escape = (s) => s.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
    const directory = /\n<penro_directory>\n([\s\S]*)\n<\/penro_directory>$/.exec(node.text);
    const text = directory
        ? escape(node.text.slice(0, directory.index)) +
            '\n<penro_directory>\n' +
            escape(directory[1]) +
            '\n</penro_directory>'
        : escape(node.text);
    const range = node.sources.length ? ` from="${node.sources[0]}" to="${node.sources.at(-1)}"` : '';
    return `<penro_summary id="${node.id}"${range}>\n${text}\n</penro_summary>`;
}
export function replacementReceipt(changes, preparationIndex, explicitPreparation = false) {
    return changes
        .flatMap((change, index) => {
        const first = change.sources[0], last = change.sources.at(-1);
        const range = first === last ? first : `${first}–${last}`;
        if (index === preparationIndex)
            return explicitPreparation ? [`Deleted preparation ${range}.`] : [];
        return [change.replacement ? `Replaced ${range} with ${change.replacement}.` : `Deleted ${range}.`];
    })
        .join(' ');
}
export function receiptMessage(text) {
    return `<penro_receipt>${text}</penro_receipt>`;
}
