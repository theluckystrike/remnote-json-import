import { describe, expect, it, vi } from 'vitest';
import { App } from 'obsidian-test-mocks/obsidian';
import RemnoteJsonImportPlugin from '../src/main';
import { DEFAULT_SETTINGS, normalizeSettings } from '../src/settings';
import { compareSnapshots, escapeText, parseExport, planImport, safeName, validateFolder, validateLayout } from '../src/importer';
import { writeImport } from '../src/writer';
import manifest from '../manifest.json';

describe('RemnoteJsonImportPlugin', () => {
	it('loads with default settings against an in-memory vault', async () => {
		const app = App.createConfigured__({ files: { 'notes/a.md': '# Hello world' } });
		const plugin = new RemnoteJsonImportPlugin(app as never, manifest as never);
		await plugin.loadSettings();
		expect(plugin.settings).toEqual(DEFAULT_SETTINGS);
	});

	it('repairs bad saved settings', () => {
		expect(normalizeSettings({ prefix: 5 as never })).toEqual(DEFAULT_SETTINGS);
		expect(normalizeSettings(null)).toEqual(DEFAULT_SETTINGS);
	});

	it('cleans up modals and state safely on unload even when close throws', () => {
		const app = App.createConfigured__({ files: {} });
		const plugin = new RemnoteJsonImportPlugin(app as never, manifest as never);
		const throwingClose = vi.fn(() => { throw new Error('already detached'); });
		const okClose = vi.fn();
		plugin.modals.add({ close: throwingClose } as never);
		plugin.modals.add({ close: okClose } as never);
		expect(() => plugin.onunload()).not.toThrow();
		expect(throwingClose).toHaveBeenCalledOnce();
		expect(okClose).toHaveBeenCalledOnce();
		expect(plugin.modals.size).toBe(0);
		expect(plugin.pro).toBeNull();
		// Idempotent second unload
		expect(() => plugin.onunload()).not.toThrow();
	});

	it('handles null, empty, BOM-only, and UTF-8 BOM JSON inputs defensively', () => {
		expect(() => parseExport(null as unknown as string)).toThrow('not valid JSON');
		expect(() => parseExport(undefined as unknown as string)).toThrow('not valid JSON');
		expect(() => parseExport('')).toThrow('not valid JSON');
		expect(() => parseExport('\uFEFF   \r\n')).toThrow('not valid JSON');
		const bomJson = '\uFEFF' + JSON.stringify({ docs: [{ _id: 'r1', key: ['Line 1\r\nLine 2'], value: [{ i: 'm', text: 'Body\r\nNext\rEnd' }] }] });
		const plan = planImport(bomJson);
		expect(plan.notes).toHaveLength(1);
		expect(plan.notes[0]!.content).not.toContain('\r');
		expect(plan.notes[0]!.content).toContain('Body\nNext\nEnd');
	});

	it('sanitizes null, BOM, CRLF, and Windows reserved names in safeName and validates folders/layouts', () => {
		expect(safeName(null as unknown as string)).toBe('Untitled');
		expect(safeName('\uFEFFCON')).toBe('_CON');
		expect(safeName('Title\r\nSub')).toBe('Title Sub');
		expect(escapeText(null as unknown as string)).toBe('');
		expect(() => validateFolder(null as unknown as string)).toThrow('new vault folder');
		expect(() => validateFolder('RemNote\\Windows')).toThrow('new vault folder');
		expect(() => validateLayout(null as never)).toThrow('valid import layout');
		expect(compareSnapshots(null as never, undefined as never)).toEqual({ added: [], changed: [], removed: [], unchanged: [] });
	});

	it('rejects empty or root folder in writeImport before touching vault', async () => {
		const app = App.createConfigured__({ files: {} });
		const plan = planImport(JSON.stringify({ docs: [{ _id: 'a', key: ['Note'] }] }));
		await expect(writeImport(app.vault as never, { ...plan, folder: '' })).rejects.toThrow('new vault folder');
		await expect(writeImport(app.vault as never, { ...plan, folder: '/' })).rejects.toThrow('new vault folder');
	});
});
