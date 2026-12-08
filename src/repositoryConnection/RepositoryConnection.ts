import { PublishBranchMissingError } from "./PublishBranchMissingError";
/* eslint-disable @typescript-eslint/no-explicit-any */
import { Octokit } from "@octokit/core";
import Logger from "js-logger";
import { CompiledPublishFile } from "src/publishFile/PublishFile";
import { IPublishPlatformConnection } from "src/models/IPublishPlatformConnection";
import { throwIfLimitError } from "src/forestry/LimitReachedError";
import {
	normalizeContentBaseDir,
	normalizeRepoDirectory,
} from "src/publisher/paths";
import { PublishPlatform } from "src/models/PublishPlatform";

const logger = Logger.get("repository-connection");

const IMAGE_PATH_BASE = "src/site/";
const NOTE_PATH_BASE = "src/site/notes/";

/**
 * Upper bound on changed files per commit in a batch publish. GitHub's
 * create-tree endpoint returns HTTP 422 "your request timed out" when a
 * single tree request carries too many entries (seen with ~600 notes), so
 * larger publishes are split into consecutive commits of this size.
 */
export const MAX_TREE_ENTRIES_PER_COMMIT = 100;

interface ITreeEntry {
	path: string;
	mode: "100644";
	type: "blob";
	/** `null` removes the path from the tree. */
	sha: string | null;
}

/** Commit/tree shas the next chunked commit builds on; advanced per commit. */
interface ICommitChainState {
	parentCommitSha: string;
	baseTreeSha: string;
	/** Branch whose ref is advanced after each commit. */
	branch: string;
}

const statusOf = (error: unknown) =>
	(error as { status?: unknown } | null)?.status;

/** `" (2/5)"` for multi-commit batches, `""` for a single commit. */
const chunkLabel = (index: number, count: number) =>
	count > 1 ? ` (${index + 1}/${count})` : "";

const chunk = <T>(items: T[], size: number): T[][] => {
	const result: T[][] = [];

	for (let i = 0; i < items.length; i += size) {
		result.push(items.slice(i, i + size));
	}

	return result;
};

export interface IPutPayload {
	path: string;
	sha?: string;
	content: string;
	branch?: string;
	message?: string;
}

export type RepositoryProgress = {
	completed: number;
	total?: number;
	message?: string;
	currentPath?: string;
};

export interface IRepositoryFile {
	path: string;
	sha: any;
	content?: any;
	[key: string]: any;
}

export interface IRepositoryTree {
	tree: Array<IRepositoryFile & { type?: string }>;
	[key: string]: unknown;
}

export type IRepositoryInfo = any;

/** Compatibility contract used by the Forgejo, SFTP, and local providers. */
export interface IRepositoryConnection {
	getContent: (...args: any[]) => Promise<any>;
	getFile: (...args: any[]) => Promise<any>;
	updateFile: (...args: any[]) => Promise<any>;
	deleteFile: (...args: any[]) => Promise<any>;
	deleteFiles: (...args: any[]) => Promise<any>;
	updateFiles: (...args: any[]) => Promise<any>;
	getLatestRelease: (...args: any[]) => Promise<any>;
	getLatestCommit: (...args: any[]) => Promise<any>;
	getRepositoryInfo: (...args: any[]) => Promise<any>;
	createBranch: (...args: any[]) => Promise<any>;
	createPullRequest: (...args: any[]) => Promise<any>;
}

/**
 * Progress reporting for a batch publish: `done`/`total` count upload
 * operations plus a final commit step, `message` names what just happened.
 */
export type PublishProgressCallback = (
	done: number,
	total: number,
	message: string,
) => void;

export type PublishBranchStatus =
	| { branch: string; exists: true }
	| { branch: string; exists: false; defaultBranch: string };

export class RepositoryConnection {
	static createBaseGardenConnection(): RepositoryConnection {
		return new RepositoryConnection({
			octoKit: new Octokit({ auth: "" }),
			userName: "oleeskild",
			pageName: "digitalgarden",
		});
	}
	private userName!: string;
	private pageName!: string;
	private contentBase!: string;
	private publishBranch?: string;
	private legacyNoteBase?: string;
	private legacyAssetBase?: string;
	private legacyPlatform?: PublishPlatform;
	octokit!: Octokit;

	constructor(
		connection: IPublishPlatformConnection | IRepositoryConnection,
	) {
		if ("getContent" in connection)
			return connection as RepositoryConnection;

		const { octoKit, userName, pageName, contentBaseDir, ...legacy } =
			connection;

		const platform = legacy.publishPlatform as PublishPlatform | undefined;
		const isForestry = platform === PublishPlatform.ForestryMd;

		const legacyToken = isForestry
			? legacy.forestrySettings?.apiKey
			: legacy.githubToken ?? legacy.gitToken;

		const legacyUser = isForestry
			? "Forestry"
			: legacy.githubUserName ?? legacy.gitUsername;

		const legacyRepo = isForestry
			? legacy.forestrySettings?.forestryPageName
			: legacy.githubRepo ?? legacy.gitRepo;

		this.pageName = pageName ?? "";
		this.userName = userName ?? legacyUser ?? "";
		this.pageName = pageName ?? legacyRepo ?? "";

		this.contentBase = normalizeContentBaseDir(
			contentBaseDir ?? legacy.contentBaseDir,
		);
		this.publishBranch = legacy.branch?.trim() || undefined;
		this.legacyNoteBase = legacy.notesDirectory;
		this.legacyAssetBase = legacy.assetsDirectory;
		this.legacyPlatform = platform;

		this.octokit =
			octoKit ??
			new Octokit({
				auth: legacyToken,
				...(isForestry
					? { baseUrl: "https://api.forestry.md/app/Garden" }
					: {}),
			});
	}

	/** Normalized content base prefix (`""` or e.g. `"Web/"`) this connection publishes under. */
	get contentBaseDir(): string {
		return this.contentBase;
	}

	getRepositoryName() {
		return this.userName + "/" + this.pageName;
	}

	get noteBase(): string {
		const base =
			this.legacyPlatform === PublishPlatform.ForestryMd
				? ""
				: normalizeRepoDirectory(this.legacyNoteBase);

		return `${this.contentBase}${base || "src/site/notes/"}`;
	}

	get assetBase(): string {
		const base =
			this.legacyPlatform === PublishPlatform.ForestryMd
				? ""
				: normalizeRepoDirectory(this.legacyAssetBase);

		return `${this.contentBase}${base || "src/site/img/user/"}`;
	}

	async createPullRequest(_input: unknown): Promise<string> {
		return "";
	}

	getBasePayload() {
		return {
			owner: this.userName,
			repo: this.pageName,
		};
	}

	/**
	 * Whether the publish branch exists. Checked on every call rather than
	 * cached: a connection can outlive the branch (deleted after a merge) or
	 * miss it being created through another connection.
	 */
	private async publishBranchExists(): Promise<boolean> {
		if (!this.publishBranch) {
			return false;
		}

		try {
			await this.octokit.request(
				"GET /repos/{owner}/{repo}/git/ref/{ref}",
				{
					...this.getBasePayload(),
					ref: `heads/${this.publishBranch}`,
				},
			);

			return true;
		} catch (error) {
			if (statusOf(error) === 404) {
				return false;
			}

			throw error;
		}
	}

	/**
	 * The ref to read when a caller asks for `ref`. `HEAD` or no ref means
	 * the garden's own branch: the publish branch when it exists. When it is
	 * missing, reads use the default branch so screens still load; writes
	 * fail instead (see {@link getWriteBranch}).
	 */
	private async resolveReadRef<T extends string | undefined>(
		ref: T,
	): Promise<string | T> {
		if (ref !== undefined && ref !== "HEAD") {
			return ref;
		}

		return (await this.publishBranchExists())
			? (this.publishBranch as string)
			: ref;
	}

	/**
	 * Name of the branch writes go to: the publish branch, or the default
	 * branch when no publish branch is set. Throws
	 * {@link PublishBranchMissingError} when the publish branch does not
	 * exist; the plugin never creates it.
	 */
	async getWriteBranch(): Promise<string> {
		if (!this.publishBranch) {
			return this.getDefaultBranch();
		}

		if (!(await this.publishBranchExists())) {
			throw new PublishBranchMissingError(this.publishBranch);
		}

		return this.publishBranch;
	}

	/**
	 * The publish branch, for passing as an explicit `branch`/`ref`. Throws
	 * like {@link getWriteBranch} when it is missing. Undefined when none is
	 * set, so requests stay exactly as they were and the API uses the
	 * default branch.
	 */
	async getPublishBranch(): Promise<string | undefined> {
		return this.publishBranch ? this.getWriteBranch() : undefined;
	}

	/**
	 * Whether the publish branch exists and, when it does not, which branch
	 * reads fall back to. Undefined when no publish branch is set. For
	 * screens that show what is in the repository, so they can say they are
	 * showing the default branch instead of presenting it as the publish
	 * branch.
	 */
	async getPublishBranchStatus(): Promise<PublishBranchStatus | undefined> {
		if (!this.publishBranch) {
			return undefined;
		}

		if (await this.publishBranchExists()) {
			return { branch: this.publishBranch, exists: true };
		}

		return {
			branch: this.publishBranch,
			exists: false,
			defaultBranch: await this.getDefaultBranch(),
		};
	}

	/** Get filetree with path and sha of each file from repository */
	async getContent(
		branch: string,
		_onProgress?: (progress: RepositoryProgress) => void,
	) {
		try {
			const response = await this.octokit.request(
				`GET /repos/{owner}/{repo}/git/trees/{tree_sha}`,
				{
					...this.getBasePayload(),
					tree_sha: await this.resolveReadRef(branch),
					recursive: "true",
					// invalidate cache
					headers: {
						"If-None-Match": "",
					},
				},
			);

			if (response.status === 200) {
				return response.data;
			}
		} catch (error) {
			throw new Error(
				`Could not get file ${""} from repository ${this.getRepositoryName()}`,
			);
		}
	}

	async getFile(path: string, branch?: string) {
		logger.info(
			`Getting file ${path} from repository ${this.getRepositoryName()}`,
		);

		try {
			// The cacheBust param defeats Electron's HTTP cache (GitHub serves
			// max-age=60): a stale response here means a stale file sha, which
			// makes the next updateFile fail as an edit conflict.
			const response = await this.octokit.request(
				`GET /repos/{owner}/{repo}/contents/{path}?cacheBust=${Date.now()}`,
				{
					...this.getBasePayload(),
					path,
					ref: await this.resolveReadRef(branch),
					headers: {
						"If-None-Match": "",
					},
				},
			);

			if (
				response.status === 200 &&
				!Array.isArray(response.data) &&
				response.data.type === "file"
			) {
				return response.data;
			}
		} catch (error) {
			throw new Error(
				`Could not get file ${path} from repository ${this.getRepositoryName()}`,
			);
		}
	}

	/**
	 * Get a blob's base64 content by sha (from a tree listing). Unlike the
	 * contents API, this works for files larger than 1 MB.
	 */
	async getBlob(fileSha: string): Promise<string | undefined> {
		try {
			const response = await this.octokit.request(
				"GET /repos/{owner}/{repo}/git/blobs/{file_sha}",
				{
					...this.getBasePayload(),
					file_sha: fileSha,
				},
			);

			if (response.status === 200) {
				return response.data.content;
			}
		} catch (error) {
			logger.error(error);
		}
	}

	async deleteFile(
		path: string,
		{ branch, sha }: { branch?: string; sha?: string },
	) {
		try {
			branch ??= await this.getPublishBranch();
			sha ??= await this.getFile(path, branch).then((file) => file?.sha);

			if (!sha) {
				console.error(
					`cannot find file ${path} on github, not removing`,
				);

				return false;
			}

			const payload = {
				...this.getBasePayload(),
				path,
				message: `Delete content ${path}`,
				sha,
				branch,
			};

			const result = await this.octokit.request(
				"DELETE /repos/{owner}/{repo}/contents/{path}",
				payload,
			);

			Logger.info(
				`Deleted file ${path} from repository ${this.getRepositoryName()}`,
			);

			return result;
		} catch (error) {
			throwIfLimitError(error);

			if (error instanceof PublishBranchMissingError) {
				throw error;
			}
			logger.error(error);

			return false;
		}
	}

	async getLatestRelease() {
		try {
			const release = await this.octokit.request(
				"GET /repos/{owner}/{repo}/releases/latest",
				this.getBasePayload(),
			);

			if (!release || !release.data) {
				logger.error("Could not get latest release");
			}

			return release.data;
		} catch (error) {
			logger.error("Could not get latest release", error);
		}
	}

	/** Latest commit on `ref`; `HEAD` means the garden's branch (see {@link resolveReadRef}). */
	async getLatestCommit(
		ref = "HEAD",
	): Promise<{ sha: string; commit: { tree: { sha: string } } } | undefined> {
		try {
			const latestCommit = await this.octokit.request(
				`GET /repos/{owner}/{repo}/commits/{ref}?cacheBust=${Date.now()}`,
				{
					...this.getBasePayload(),
					ref: await this.resolveReadRef(ref),
				},
			);

			if (!latestCommit || !latestCommit.data) {
				logger.error("Could not get latest commit");
			}

			return latestCommit.data;
		} catch (error) {
			logger.error("Could not get latest commit", error);
		}
	}

	async updateFile({ path, sha, content, branch, message }: IPutPayload) {
		try {
			const payload = {
				...this.getBasePayload(),
				path,
				message: message ?? `Update file ${path}`,
				content,
				sha,
				branch: branch ?? (await this.getPublishBranch()),
			};

			return await this.octokit.request(
				"PUT /repos/{owner}/{repo}/contents/{path}",
				payload,
			);
		} catch (error) {
			throwIfLimitError(error);

			if (error instanceof PublishBranchMissingError) {
				throw error;
			}
			logger.error(error);
		}
	}

	/**
	 * Delete the given full repo paths from the write branch. Like
	 * {@link updateFiles}, large deletions are split into consecutive commits
	 * of at most {@link MAX_TREE_ENTRIES_PER_COMMIT} entries so GitHub's
	 * create-tree endpoint does not time out, and the branch is advanced after
	 * every commit so partial progress is kept. Throws on failure.
	 */
	async deleteFiles(
		repoPaths: string[],
		onProgress?: PublishProgressCallback,
	) {
		if (repoPaths.length === 0) {
			return;
		}

		// Resolve (and check) the branch once, then build on that branch's
		// tip by name: re-resolving HEAD would repeat the existence check and
		// could fall back to the default branch if the publish branch
		// disappeared in between.
		const branch = await this.getWriteBranch();
		const latestCommit = await this.getLatestCommit(branch);

		if (!latestCommit) {
			throw new Error("Could not get latest commit");
		}

		const state: ICommitChainState = {
			parentCommitSha: latestCommit.sha,
			baseTreeSha: latestCommit.commit.tree.sha,
			branch,
		};

		const chunks = chunk(repoPaths, MAX_TREE_ENTRIES_PER_COMMIT);
		const totalSteps = repoPaths.length + chunks.length;
		let stepsDone = 0;

		onProgress?.(0, totalSteps, "Deleting files…");

		for (const [index, pathChunk] of chunks.entries()) {
			const commitLabel = chunkLabel(index, chunks.length);

			onProgress?.(
				stepsDone,
				totalSteps,
				`Deleting ${pathChunk.length} files${commitLabel}…`,
			);

			await this.commitTreeEntries(
				pathChunk.map((path) => ({
					path,
					mode: "100644" as const,
					type: "blob" as const,
					sha: null,
				})),
				`Deleted multiple files${commitLabel}`,
				state,
			);

			stepsDone += pathChunk.length + 1;

			onProgress?.(
				stepsDone,
				totalSteps,
				`Deleted ${pathChunk.length} files`,
			);
		}

		onProgress?.(totalSteps, totalSteps, "Deleted");
	}

	/**
	 * Create a tree on top of `state.baseTreeSha` with the given entries,
	 * commit it on top of `state.parentCommitSha`, advance `state.branch` to
	 * it, and update `state` so the next call chains onto this commit.
	 */
	private async commitTreeEntries(
		tree: ITreeEntry[],
		message: string,
		state: ICommitChainState,
	) {
		const newTree = await this.octokit.request(
			"POST /repos/{owner}/{repo}/git/trees",
			{
				...this.getBasePayload(),
				base_tree: state.baseTreeSha,
				tree,
			},
		);

		const newCommit = await this.octokit.request(
			"POST /repos/{owner}/{repo}/git/commits",
			{
				...this.getBasePayload(),
				message,
				tree: newTree.data.sha,
				parents: [state.parentCommitSha],
			},
		);

		await this.octokit.request(
			"PATCH /repos/{owner}/{repo}/git/refs/heads/{branch}",
			{
				...this.getBasePayload(),
				branch: state.branch,
				sha: newCommit.data.sha,
			},
		);

		state.parentCommitSha = newCommit.data.sha;
		state.baseTreeSha = newTree.data.sha;
	}

	/**
	 * Publish notes and their changed images as one commit (or a few chained
	 * commits for very large batches). Returns the paths whose upload failed
	 * and were logged and left out of the commit, so callers can tell a
	 * partial publish from a full one.
	 */
	async updateFiles(
		files: CompiledPublishFile[],
		remoteImageHashes: Record<string, string> = {},
		onProgress?: PublishProgressCallback,
	): Promise<string[]> {
		// Resolve (and check) the branch once, then build on that branch's
		// tip by name: re-resolving HEAD would repeat the existence check and
		// could fall back to the default branch if the publish branch
		// disappeared in between.
		const branch = await this.getWriteBranch();
		const latestCommit = await this.getLatestCommit(branch);

		if (!latestCommit) {
			logger.error("Could not get latest commit");

			return files.map((file) => file.getPath());
		}

		const normalizePath = (path: string) =>
			path.startsWith("/") ? path.slice(1) : path;

		// One upload job per note and per changed image. Each uploads a blob
		// and resolves to its tree entry (or undefined when the upload failed
		// and was logged).
		const uploadNote = async (
			file: CompiledPublishFile,
		): Promise<ITreeEntry | undefined> => {
			const [text, _] = file.compiledFile;

			try {
				const blob = await this.octokit.request(
					"POST /repos/{owner}/{repo}/git/blobs",
					{
						...this.getBasePayload(),
						content: text,
						encoding: "utf-8",
					},
				);

				return {
					path: `${this.contentBase}${NOTE_PATH_BASE}${normalizePath(
						file.getPath(),
					)}`,
					mode: "100644",
					type: "blob",
					sha: blob.data.sha,
				};
			} catch (error) {
				throwIfLimitError(error);
				logger.error(error);
			}
		};

		// Filter out unchanged images before creating blobs
		const allImages = files.flatMap((x) => x.compiledFile[1].images);

		const imagesToUpload = allImages.filter((asset) => {
			// Convert asset path to hash key: /img/user/attachments/image.png -> attachments/image.png
			const hashKey = asset.path.replace("/img/user/", "");
			const remoteHash = remoteImageHashes[hashKey];

			// Skip if unchanged (local hash matches remote hash)
			if (
				remoteHash &&
				asset.localHash &&
				remoteHash === asset.localHash
			) {
				logger.debug(`Skipping unchanged image: ${asset.path}`);

				return false;
			}

			return true;
		});

		const uploadImage = async (
			asset: (typeof imagesToUpload)[number],
		): Promise<ITreeEntry | undefined> => {
			try {
				const blob = await this.octokit.request(
					"POST /repos/{owner}/{repo}/git/blobs",
					{
						...this.getBasePayload(),
						content: asset.content,
						encoding: "base64",
					},
				);

				return {
					path: `${this.contentBase}${IMAGE_PATH_BASE}${normalizePath(
						asset.path,
					)}`,
					mode: "100644",
					type: "blob",
					sha: blob.data.sha,
				};
			} catch (error) {
				throwIfLimitError(error);
				logger.error(error);
			}
		};

		const jobs: {
			path: string;
			run: () => Promise<ITreeEntry | undefined>;
		}[] = [
			...files.map((file) => ({
				path: file.getPath(),
				run: () => uploadNote(file),
			})),
			...imagesToUpload.map((asset) => ({
				path: asset.path,
				run: () => uploadImage(asset),
			})),
		];

		// GitHub's create-tree endpoint times out on very large trees ("Sorry,
		// your request timed out. It's likely that your input was too large to
		// process"), so a big publish is split into several commits, each
		// holding at most MAX_TREE_ENTRIES_PER_COMMIT changed files. Every
		// commit builds on the previous one and the branch ref is advanced
		// after each, so a failure part-way through keeps what was already
		// published. Chunking also bounds how many blob uploads run at once.
		const chunks = chunk(jobs, MAX_TREE_ENTRIES_PER_COMMIT);

		// Upload progress: one unit per blob upload plus one per commit.
		const totalSteps = jobs.length + chunks.length;
		let stepsDone = 0;

		onProgress?.(0, totalSteps, "Uploading files…");

		const state: ICommitChainState = {
			parentCommitSha: latestCommit.sha,
			baseTreeSha: latestCommit.commit.tree.sha,
			branch,
		};

		const failedPaths: string[] = [];

		for (const [index, jobChunk] of chunks.entries()) {
			const treeList = await Promise.all(
				jobChunk.map(async (job) => {
					const entry = await job.run();
					stepsDone += 1;
					onProgress?.(stepsDone, totalSteps, `Uploaded ${job.path}`);

					if (!entry) {
						failedPaths.push(job.path);
					}

					return entry;
				}),
			);

			//Filter away undefined values
			const tree = treeList.filter(
				(x): x is ITreeEntry => x !== undefined,
			);

			const commitLabel = chunkLabel(index, chunks.length);

			onProgress?.(
				stepsDone,
				totalSteps,
				`Creating commit${commitLabel}…`,
			);

			if (tree.length > 0) {
				await this.commitTreeEntries(
					tree,
					`Published multiple files${commitLabel}`,
					state,
				);
			}

			stepsDone += 1;
		}

		onProgress?.(totalSteps, totalSteps, "Published");

		return failedPaths;
	}

	/**
	 * Commit a set of raw file additions/updates and deletions as one atomic
	 * commit on the write branch (blobs → tree → commit → ref, the same
	 * flow as {@link updateFiles}). Used by the garden plugin installer so an
	 * install, update, or uninstall is always a single commit. Paths are full
	 * repo paths; addition content is base64. Throws on failure — callers
	 * surface the error to the user.
	 */
	async commitChanges({
		additions = [],
		deletions = [],
		message,
	}: {
		additions?: { path: string; content: string }[];
		deletions?: string[];
		message: string;
	}) {
		if (additions.length === 0 && deletions.length === 0) {
			return;
		}

		// Resolve (and check) the branch once, then build on that branch's
		// tip by name: re-resolving HEAD would repeat the existence check and
		// could fall back to the default branch if the publish branch
		// disappeared in between.
		const branch = await this.getWriteBranch();
		const latestCommit = await this.getLatestCommit(branch);

		if (!latestCommit) {
			throw new Error("Could not get latest commit");
		}

		const commitSha = await this.createCommit({
			additions,
			deletions,
			message,
			parent: latestCommit,
		});

		await this.octokit.request(
			"PATCH /repos/{owner}/{repo}/git/refs/heads/{branch}",
			{
				...this.getBasePayload(),
				branch,
				sha: commitSha,
			},
		);
	}

	/**
	 * Create one commit on top of `parent` holding the given additions and
	 * deletions (blobs → tree → commit) without moving any ref, and return
	 * its sha. Until a ref points at it the commit is invisible, so a failure
	 * part way leaves the repository untouched. Throws on failure.
	 */
	async createCommit({
		additions = [],
		deletions = [],
		message,
		parent,
	}: {
		additions?: { path: string; content: string }[];
		deletions?: string[];
		message: string;
		parent: { sha: string; commit: { tree: { sha: string } } };
	}): Promise<string> {
		const additionEntries = await Promise.all(
			additions.map(async (file) => {
				const blob = await this.octokit.request(
					"POST /repos/{owner}/{repo}/git/blobs",
					{
						...this.getBasePayload(),
						content: file.content,
						encoding: "base64",
					},
				);

				return {
					path: file.path,
					mode: "100644" as const,
					type: "blob" as const,
					sha: blob.data.sha,
				};
			}),
		);

		const deletionEntries = deletions.map((path) => ({
			path,
			mode: "100644" as const,
			type: "blob" as const,
			sha: null,
		}));

		const newTree = await this.octokit.request(
			"POST /repos/{owner}/{repo}/git/trees",
			{
				...this.getBasePayload(),
				base_tree: parent.commit.tree.sha,
				tree: [...additionEntries, ...deletionEntries],
			},
		);

		const newCommit = await this.octokit.request(
			"POST /repos/{owner}/{repo}/git/commits",
			{
				...this.getBasePayload(),
				message,
				tree: newTree.data.sha,
				parents: [parent.sha],
			},
		);

		return newCommit.data.sha;
	}

	async getRepositoryInfo() {
		const repoInfo = await this.octokit
			.request("GET /repos/{owner}/{repo}", {
				...this.getBasePayload(),
			})
			.catch((error) => {
				logger.error(error);

				logger.warn(
					`Could not get repository info for ${this.getRepositoryName()}`,
				);

				return undefined;
			});

		return repoInfo?.data;
	}

	/** Name of the repository's default branch. Throws on failure. */
	async getDefaultBranch(): Promise<string> {
		const repoData = await this.octokit.request(
			"GET /repos/{owner}/{repo}",
			{
				...this.getBasePayload(),
			},
		);

		return repoData.data.default_branch;
	}

	async createBranch(branchName: string, sha: string) {
		await this.octokit.request("POST /repos/{owner}/{repo}/git/refs", {
			...this.getBasePayload(),
			ref: `refs/heads/${branchName}`,
			sha,
		});
	}
}

export type TRepositoryContent = Awaited<
	ReturnType<typeof RepositoryConnection.prototype.getContent>
>;
