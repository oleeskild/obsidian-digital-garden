import { FrontMatterCache, stringifyYaml } from "obsidian";
import {
	getGardenPathForNote,
	sanitizePermalink,
	kebabize,
	getRewriteRules,
} from "../utils/utils";
import DigitalGardenSettings from "../models/settings";
import { PathRewriteRules } from "../repositoryConnection/DigitalGardenSiteManager";
import { PublishFile } from "../publishFile/PublishFile";
import { resolveFrontmatterValue } from "./frontmatterLinks";

export type TFrontmatter = Record<string, unknown> & {
	"dg-path"?: string;
	"dg-permalink"?: string;
	permalink?: string;
	"dg-home"?: boolean;
	"dg-hide-in-graph"?: boolean;
	"dg-hide"?: boolean;
	"dg-hide-in-filetree"?: boolean;
	"dg-pinned"?: boolean;
	"dg-metatags"?: string;
	tags?: string;
};

export type TPublishedFrontMatter = Record<string, unknown> & {
	tags?: string[];
	metatags?: string;
	pinned?: boolean;
	permalink?: string;
	hide?: boolean;
	hideInFiletree?: boolean;
	hideInGraph?: boolean;
};

export class FrontmatterCompiler {
	private readonly settings: DigitalGardenSettings;
	private readonly rewriteRules: PathRewriteRules;

	constructor(settings: DigitalGardenSettings) {
		this.settings = settings;
		this.rewriteRules = getRewriteRules(settings.pathRewriteRules);
	}

	compile(
		file: PublishFile,
		frontmatter: FrontMatterCache,
		{
			includeFileTimestamps = false,
		}: { includeFileTimestamps?: boolean } = {},
	): string {
		const fileFrontMatter = { ...frontmatter };
		delete fileFrontMatter["position"];

		let publishedFrontMatter: TPublishedFrontMatter = {};

		// Keep the source marker when it exists, but do not add dg-publish to
		// notes that are published through the global default setting.
		if (
			Object.prototype.hasOwnProperty.call(fileFrontMatter, "dg-publish")
		) {
			publishedFrontMatter["dg-publish"] = fileFrontMatter["dg-publish"];
		}

		publishedFrontMatter = this.addPermalink(
			fileFrontMatter,
			publishedFrontMatter,
			file.getPath(),
		);

		publishedFrontMatter = this.addDefaultPassThrough(
			fileFrontMatter,
			publishedFrontMatter,
		);

		publishedFrontMatter = this.addContentClasses(
			fileFrontMatter,
			publishedFrontMatter,
		);

		publishedFrontMatter = this.addPageTags(
			fileFrontMatter,
			publishedFrontMatter,
		);

		publishedFrontMatter = this.addFrontMatterSettings(
			fileFrontMatter,
			publishedFrontMatter,
		);

		publishedFrontMatter = this.addNoteIconFrontMatter(
			fileFrontMatter,
			publishedFrontMatter,
		);

		publishedFrontMatter =
			this.addTimestampsFrontmatter(file)(publishedFrontMatter);

		if (includeFileTimestamps) {
			publishedFrontMatter = this.addFileTimestamps(
				file,
				publishedFrontMatter,
			);
		}

		// Always include all user frontmatter properties, safely nested
		// under "dg-note-properties" to avoid clashing with 11ty reserved
		// keys (date, layout, pagination, etc.) that would crash the build.
		// The bases engine reads from this nested object when evaluating queries.
		const userProperties = this.resolveLinkProperties(
			this.extractUserProperties(fileFrontMatter),
			file,
		);

		const fullFrontMatter = publishedFrontMatter?.dgPassFrontmatter
			? {
					...fileFrontMatter,
					...publishedFrontMatter,
					"dg-note-properties": userProperties,
			  }
			: {
					...userProperties,
					...publishedFrontMatter,
					"dg-note-properties": userProperties,
			  };

		const frontMatterString =
			this.settings.frontmatterFormat === "yaml"
				? stringifyYaml(fullFrontMatter).trimEnd()
				: JSON.stringify(fullFrontMatter);

		return `---\n${frontMatterString}\n---\n`;
	}

	private addPermalink(
		baseFrontMatter: TFrontmatter,
		newFrontMatter: TPublishedFrontMatter,
		filePath: string,
	) {
		const publishedFrontMatter = { ...newFrontMatter };

		const gardenPath =
			baseFrontMatter && baseFrontMatter["dg-path"]
				? baseFrontMatter["dg-path"]
				: getGardenPathForNote(filePath, this.rewriteRules);

		if (gardenPath != filePath) {
			publishedFrontMatter["dg-path"] = gardenPath;
		}

		if (baseFrontMatter && baseFrontMatter["dg-permalink"]) {
			publishedFrontMatter["dg-permalink"] =
				baseFrontMatter["dg-permalink"];

			publishedFrontMatter["permalink"] = sanitizePermalink(
				baseFrontMatter["dg-permalink"],
			);
		} else if (baseFrontMatter?.permalink) {
			publishedFrontMatter["permalink"] = baseFrontMatter.permalink;
		}

		return publishedFrontMatter;
	}

	private addDefaultPassThrough(
		baseFrontMatter: TFrontmatter,
		newFrontMatter: TPublishedFrontMatter,
	) {
		// Eventually we will add other pass-throughs here. e.g. tags.
		const publishedFrontMatter = { ...newFrontMatter };

		if (baseFrontMatter) {
			if (baseFrontMatter["title"]) {
				publishedFrontMatter["title"] = baseFrontMatter["title"];
			}

			if (baseFrontMatter["dg-metatags"]) {
				publishedFrontMatter["metatags"] =
					baseFrontMatter["dg-metatags"];
			}

			if (baseFrontMatter["dg-hide"]) {
				publishedFrontMatter["hide"] = baseFrontMatter["dg-hide"];
			}

			if (baseFrontMatter["dg-hide-in-filetree"]) {
				publishedFrontMatter["hideInFiletree"] =
					baseFrontMatter["dg-hide-in-filetree"];
			}

			if (baseFrontMatter["dg-hide-in-graph"]) {
				publishedFrontMatter["hideInGraph"] =
					baseFrontMatter["dg-hide-in-graph"];
			}

			if (baseFrontMatter["dg-pinned"]) {
				publishedFrontMatter["pinned"] = baseFrontMatter["dg-pinned"];
			}
		}

		return publishedFrontMatter;
	}

	private addPageTags(
		fileFrontMatter: TFrontmatter,
		publishedFrontMatterWithoutTags: TPublishedFrontMatter,
	) {
		const publishedFrontMatter = { ...publishedFrontMatterWithoutTags };

		if (fileFrontMatter) {
			const tags =
				(typeof fileFrontMatter["tags"] === "string"
					? fileFrontMatter["tags"].split(/,\s*/)
					: fileFrontMatter["tags"]) || [];

			if (fileFrontMatter["dg-home"] && !tags.contains("gardenEntry")) {
				tags.push("gardenEntry");
			}

			if (tags.length > 0) {
				publishedFrontMatter["tags"] = tags;
			}
		}

		return publishedFrontMatter;
	}

	private addContentClasses(
		baseFrontMatter: TFrontmatter,
		newFrontMatter: TPublishedFrontMatter,
	) {
		const publishedFrontMatter = { ...newFrontMatter };

		if (baseFrontMatter) {
			const contentClassesKey = this.settings.contentClassesKey;
			const contentClasses = baseFrontMatter[contentClassesKey];

			if (contentClassesKey && contentClasses) {
				if (typeof contentClasses == "string") {
					publishedFrontMatter["contentClasses"] = contentClasses;
				} else if (Array.isArray(contentClasses)) {
					publishedFrontMatter["contentClasses"] =
						contentClasses.join(" ");
				} else {
					publishedFrontMatter["contentClasses"] = "";
				}
			}
		}

		return publishedFrontMatter;
	}

	/**
	 * Adds the created and updated timestamps to the compiled frontmatter if specified in user settings
	 */
	private addTimestampsFrontmatter =
		(file: PublishFile) => (newFrontMatter: TPublishedFrontMatter) => {
			//If all note icon settings are disabled, don't change the frontmatter, so that people won't see all their notes as changed in the publication center
			const { showCreatedTimestamp, showUpdatedTimestamp } =
				this.settings;

			const updatedAt = file.meta.getUpdatedAt();
			const createdAt = file.meta.getCreatedAt();

			if (createdAt && showCreatedTimestamp) {
				newFrontMatter["created"] = createdAt;
			}

			if (updatedAt && showUpdatedTimestamp) {
				newFrontMatter["updated"] = updatedAt;
			}

			return newFrontMatter;
		};

	/**
	 * The file's own timestamps for bases' file.ctime / file.mtime. Kept
	 * apart from created/updated, which follow the display settings and may
	 * hold a custom frontmatter date instead.
	 */
	private addFileTimestamps(
		file: PublishFile,
		newFrontMatter: TPublishedFrontMatter,
	): TPublishedFrontMatter {
		return {
			...newFrontMatter,
			ctime: file.meta.getFileCreatedAt(),
			mtime: file.meta.getFileUpdatedAt(),
		};
	}

	private addNoteIconFrontMatter(
		baseFrontMatter: TFrontmatter,
		newFrontMatter: TPublishedFrontMatter,
	) {
		if (!baseFrontMatter) {
			baseFrontMatter = {};
		}

		//If all note icon settings are disabled, don't change the frontmatter, so that people won't see all their notes as changed in the publication center
		if (
			!this.settings.showNoteIconInFileTree &&
			!this.settings.showNoteIconOnInternalLink &&
			!this.settings.showNoteIconOnTitle &&
			!this.settings.showNoteIconOnBackLink
		) {
			return newFrontMatter;
		}

		const publishedFrontMatter = { ...newFrontMatter };
		const noteIconKey = this.settings.noteIconKey;

		if (baseFrontMatter[noteIconKey] !== undefined) {
			publishedFrontMatter["noteIcon"] = baseFrontMatter[noteIconKey];
		} else {
			publishedFrontMatter["noteIcon"] = this.settings.defaultNoteIcon;
		}

		return publishedFrontMatter;
	}

	private addFrontMatterSettings(
		baseFrontMatter: Record<string, unknown>,
		newFrontMatter: Record<string, unknown>,
	) {
		if (!baseFrontMatter) {
			baseFrontMatter = {};
		}
		const publishedFrontMatter = { ...newFrontMatter };

		for (const key of Object.keys(this.settings.defaultNoteSettings)) {
			const settingValue = baseFrontMatter[kebabize(key)];

			if (settingValue) {
				publishedFrontMatter[key] = settingValue;
			}
		}

		const dgPassFrontmatter =
			this.settings.defaultNoteSettings.dgPassFrontmatter;

		if (dgPassFrontmatter) {
			publishedFrontMatter.dgPassFrontmatter = dgPassFrontmatter;
		}

		return publishedFrontMatter;
	}

	/**
	 * Rewrite link-shaped property values (images and note wikilinks,
	 * including arrays of them) to full vault paths via the vault's own
	 * link resolution, so the published values match where assets are
	 * uploaded and which notes they target.
	 */
	private resolveLinkProperties(
		userProps: Record<string, unknown>,
		file: PublishFile,
	): Record<string, unknown> {
		const resolved: Record<string, unknown> = {};

		for (const [key, value] of Object.entries(userProps)) {
			resolved[key] = resolveFrontmatterValue(
				value,
				(linkpath) =>
					file.metadataCache.getFirstLinkpathDest(
						linkpath,
						file.getPath(),
					)?.path ?? null,
			);
		}

		return resolved;
	}

	private extractUserProperties(
		frontmatter: Record<string, unknown>,
	): Record<string, unknown> {
		if (!frontmatter) return {};

		const skipKeys = new Set([
			"position", // Obsidian internal
			"dg-publish",
			"dg-home",
			"dg-path",
			"dg-permalink",
			"dg-hide",
			"dg-hide-in-filetree",
			"dg-hide-in-graph",
			"dg-pinned",
			"dg-metatags",
			"dg-pass-frontmatter",
			"dg-content-classes",
			"dg-note-icon",
		]);

		const userProps: Record<string, unknown> = {};

		for (const [key, value] of Object.entries(frontmatter)) {
			if (skipKeys.has(key)) continue;

			if (key.startsWith("dg-") || key.startsWith("dg_")) continue;

			userProps[key] = value;
		}

		return userProps;
	}
}
