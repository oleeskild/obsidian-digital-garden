import { ILogLevel } from "js-logger";
import { PublishPlatform } from "./PublishPlatform";
import { GitProvider, PublicationProvider } from "./PublicationProvider";

export const DEFAULT_SFTP_PRIVATE_KEY_PATH = "~/.ssh/id_ed25519";

/** Saved to data.json, changing requires a migration */
export default interface DigitalGardenSettings {
	/** Upstream GitHub naming retained alongside the hosts provider settings. */
	githubToken: string;
	githubRepo: string;
	githubUserName: string;
	gitToken?: string;
	gitRepo?: string;
	gitUsername?: string;
	/** REST API root, e.g. https://git.example.com/api/v1. */
	forgejoApiUrl?: string;

	// SFTP
	sftpHost?: string;
	sftpPort?: number;
	sftpUsername?: string;
	sftpPassword?: string;
	sftpPrivateKeyPath?: string;
	sftpPrivateKeyPassphrase?: string;
	sftpRemoteRoot?: string;
	/** OpenSSH SHA256 fingerprint, for example SHA256:abc... */
	sftpHostKeyFingerprint?: string;

	gardenBaseUrl: string;
	prHistory: string[];

	theme: string;
	baseTheme: string;
	faviconPath: string;
	logoPath: string;
	/** CSS height for the site logo, e.g. "40" (px) or "3rem". Empty = template default. */
	logoHeight: string;
	mainLanguage: string;
	useFullResolutionImages: boolean;

	siteName: string;

	noteSettingsIsInitialized: boolean;

	slugifyEnabled: boolean;
	excalidrawSvgExportEnabled: boolean;

	noteIconKey: string;
	defaultNoteIcon: string;
	showNoteIconOnTitle: boolean;
	showNoteIconInFileTree: boolean;
	showNoteIconOnInternalLink: boolean;
	showNoteIconOnBackLink: boolean;

	showCreatedTimestamp: boolean;
	createdTimestampKey: string;

	showUpdatedTimestamp: boolean;
	updatedTimestampKey: string;

	timestampFormat: string;

	styleSettingsCss: string;
	styleSettingsBodyClasses: string;

	pathRewriteRules: string;
	customFilters: Array<{ pattern: string; flags: string; replace: string }>;
	contentClassesKey: string;

	publishPlatform: PublishPlatform;
	publicationProvider?: PublicationProvider;
	gitProvider?: GitProvider;
	publishByDefault?: boolean;
	/** Vault-relative notes, assets, or folders ignored by publication. */
	ignoredPaths: string[];
	linkFormat?: "markdown" | "wikilink";
	frontmatterFormat?: "json" | "yaml";
	forestrySettings: {
		forestryPageName: string;
		apiKey: string;
		baseUrl: string;
	};

	defaultNoteSettings: {
		dgHomeLink: boolean;
		dgPassFrontmatter: boolean;
		dgShowBacklinks: boolean;
		dgShowLocalGraph: boolean;
		dgShowGraphDepthControl: boolean;
		dgShowInlineTitle: boolean;
		dgShowFileTree: boolean;
		dgEnableSearch: boolean;
		dgShowToc: boolean;
		dgLinkPreview: boolean;
		dgShowTags: boolean;
	};

	uiStrings: {
		backlinkHeader: string;
		noBacklinksMessage: string;
		searchButtonText: string;
		searchPlaceholder: string;
		searchNotStarted: string;
		searchEnterHotkey: string;
		searchEnterHint: string;
		searchNavigateHotkey: string;
		searchNavigateHint: string;
		searchCloseHotkey: string;
		searchCloseHint: string;
		searchNoResults: string;
		searchPreviewPlaceholder: string;
		canvasDragHint: string;
		canvasZoomHint: string;
		canvasResetHint: string;
	};

	navigationOrder?: Record<string, string[]>;

	/**
	 * The site's .env values as of the last time this vault read or wrote
	 * them. Local values that differ from it are edits not yet published.
	 */
	siteSettingsBaseline?: Record<string, string>;

	/** The site's navigation order (JSON, "" for none) as last read or written. */
	siteNavigationBaseline?: string;

	/** Logo and favicon paths as last uploaded to the site. */
	siteAssetBaseline?: { logoPath: string; faviconPath: string };

	/** When true, publishing a note never asks whether to make it the home page. */
	dontAskAboutHomePage?: boolean;

	/** When true, the "switch to Forestry.md" nudge in the self-hosted setup is hidden. */
	hideForestryUpgradeNotice?: boolean;

	/**
	 * Self-hosted only: branch the plugin reads from and commits to instead
	 * of the repository's default branch. Unset = the default branch.
	 */
	publishBranch?: string;

	/**
	 * Community garden plugins can be browsed and installed only after the
	 * user has turned them on once and accepted the third-party code warning.
	 */
	gardenCommunityPluginsEnabled?: boolean;

	/** Set once the user has dismissed the "Site settings have moved" notice. */
	siteSettingsMovedNoticeDismissed?: boolean;

	/** When true, the automatic startup check for site template updates (and its Notice) is skipped. Manually checking/updating in settings still works. */
	disableTemplateUpdateNotice?: boolean;

	ENABLE_DEVELOPER_TOOLS?: boolean;
	devPluginPath?: string;
	logLevel?: ILogLevel;
	localExportPath?: string;
	/** Dev-only opt-in: run the local export automatically on plugin load. */
	localExportOnLoad?: boolean;
	/** Repository-relative destinations. Empty values retain the template defaults. */
	notesDirectory?: string;
	assetsDirectory?: string;
	siteDirectory?: string;
	settingsFilePath?: string;
	contentBaseDir?: string;
}
