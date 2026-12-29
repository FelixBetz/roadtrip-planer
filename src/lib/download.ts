/** Content-Disposition für einen Download mit dem Reisenamen als Dateiname (RFC 6266). */
export function attachment(name: string, ext: string): string {
    const clean = name.replace(/[\\/:*?<>|]/g, '-').replace(/["\r\n]/g, '').trim() || 'Reise';
    const ascii = clean.replace(/[^\x20-\x7e]/g, '');
    return `attachment; filename="${ascii || 'Reise'}.${ext}"; filename*=UTF-8''${encodeURIComponent(clean)}.${ext}`;
}
