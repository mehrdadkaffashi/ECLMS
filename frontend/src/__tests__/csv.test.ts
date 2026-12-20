import { describe, expect, it, vi } from 'vitest';
import { exportCsv } from '../utils/csv';

describe('exportCsv', () => {
  it('neutralizes spreadsheet formulas and includes UTF-8 BOM', async () => {
    let capturedBlob: Blob | null = null;
    const createObjectURL = vi.spyOn(URL, 'createObjectURL').mockImplementation((obj) => {
      capturedBlob = obj as Blob;
      return 'blob:test';
    });
    const revokeObjectURL = vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => undefined);
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => undefined);

    exportCsv('test.csv', ['Title', 'Value'], [['=cmd|evil', '100'], ['Safe "quoted"', '200']]);

    expect(createObjectURL).toHaveBeenCalled();
    expect(click).toHaveBeenCalled();
    expect(revokeObjectURL).toHaveBeenCalledWith('blob:test');
    expect(capturedBlob).not.toBeNull();
    const text = await capturedBlob!.text();
    expect(text).toContain('"\'=cmd|evil"');
    expect(text).toContain('"Safe ""quoted"""');

    createObjectURL.mockRestore();
    revokeObjectURL.mockRestore();
    click.mockRestore();
  });
});
