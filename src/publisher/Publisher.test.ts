import type { MetadataCache, Vault } from "obsidian";
import { PublishPlatform } from "../models/PublishPlatform";
import type DigitalGardenSettings from "../models/settings";
import { SftpRepositoryConnection } from "../repositoryConnection/SftpRepositoryConnection";
import Publisher from "./Publisher";

jest.mock("obsidian", () => ({
	...jest.requireActual("../../__mocks__/obsidian"),
	Platform: { isDesktop: true },
}));

it("deletes removed SFTP notes without requiring GitHub credentials", async () => {
	const settings = {
		pathRewriteRules: "",
		publishPlatform: PublishPlatform.Sftp,
		sftpHost: "nas.example",
		sftpUsername: "publisher",
		sftpRemoteRoot: "/docker/moon",
		notesDirectory: "garden/notes",
	} as DigitalGardenSettings;
	const publisher = new Publisher({} as Vault, {} as MetadataCache, settings);

	const deleteFiles = jest.spyOn(
		SftpRepositoryConnection.prototype,
		"deleteFiles",
	);
	deleteFiles.mockResolvedValue(undefined);

	try {
		await expect(
			publisher.deleteBatch(["Removed.md"], []),
		).resolves.toEqual({
			success: true,
		});

		expect(deleteFiles).toHaveBeenCalledWith(
			["garden/notes/Removed.md"],
			undefined,
		);
	} finally {
		deleteFiles.mockRestore();
	}
});
