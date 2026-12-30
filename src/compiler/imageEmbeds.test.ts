import { MetadataCache, Vault } from "obsidian";
import DigitalGardenSettings from "../models/settings";
import { GardenPageCompiler } from "./GardenPageCompiler";
import { PublishFile } from "../publishFile/PublishFile";

jest.mock("obsidian", () => ({
	parseYaml: jest.fn(),
	stringifyYaml: jest.fn(),
	getLinkpath: (linkpath: string) => linkpath,
	arrayBufferToBase64: () => "aW1hZ2U=",
	Notice: jest.fn(),
}));

const getCompiler = () =>
	new GardenPageCompiler(
		{
			readBinary: jest.fn(async () => new ArrayBuffer(8)),
		} as unknown as Vault,
		{ pathRewriteRules: "" } as DigitalGardenSettings,
		{
			getFirstLinkpathDest: jest.fn((linkpath: string) => ({
				path: `Images/${linkpath}`,
				name: linkpath,
				basename: linkpath.split(".")[0],
				extension: "png",
				stat: { size: 1000 },
			})),
		} as unknown as MetadataCache,
		jest.fn(),
	);

const publishFile = {
	getPath: () => "Notes/Note.md",
} as PublishFile;

const convert = async (markdown: string) => {
	const [text] =
		await getCompiler().convertEmbeddedAssets(publishFile)(markdown);

	return text;
};

describe("Image wikilink embeds", () => {
	it("keeps a single metadata value", async () => {
		expect(await convert("![[photo.png|dark]]\n")).toBe(
			"![photo.png\\|dark](/img/user/Images/photo.png)\n",
		);
	});

	it("keeps a size on its own", async () => {
		expect(await convert("![[photo.png|300]]\n")).toBe(
			"![photo.png\\|300](/img/user/Images/photo.png)\n",
		);
	});

	it("keeps every metadata value when there is no size", async () => {
		expect(await convert("![[photo.png|dark|rounded]]\n")).toBe(
			"![photo.png\\|dark rounded](/img/user/Images/photo.png)\n",
		);

		expect(await convert("![[photo.png|a|b|c]]\n")).toBe(
			"![photo.png\\|a b c](/img/user/Images/photo.png)\n",
		);
	});

	it("keeps every metadata value before a size", async () => {
		expect(await convert("![[photo.png|dark|rounded|300]]\n")).toBe(
			"![photo.png\\|dark rounded\\|300](/img/user/Images/photo.png)\n",
		);
	});
});
