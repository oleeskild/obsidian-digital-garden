import { siteTrackerNeedsRebuild } from "./siteTrackerSync";

describe("siteTrackerNeedsRebuild", () => {
	it("leaves a GitHub garden alone on every settings save (#861)", () => {
		expect(
			siteTrackerNeedsRebuild({
				enabled: false,
				hasTracker: false,
				trackerApiKey: null,
				apiKey: "",
			}),
		).toBe(false);
	});

	it("leaves a running tracker with the same key alone", () => {
		expect(
			siteTrackerNeedsRebuild({
				enabled: true,
				hasTracker: true,
				trackerApiKey: "key",
				apiKey: "key",
			}),
		).toBe(false);
	});

	it("starts a tracker when Forestry is connected", () => {
		expect(
			siteTrackerNeedsRebuild({
				enabled: true,
				hasTracker: false,
				trackerApiKey: null,
				apiKey: "key",
			}),
		).toBe(true);
	});

	it("restarts the tracker when the key changes", () => {
		expect(
			siteTrackerNeedsRebuild({
				enabled: true,
				hasTracker: true,
				trackerApiKey: "old",
				apiKey: "new",
			}),
		).toBe(true);
	});

	it("stops the tracker when switching away from Forestry", () => {
		expect(
			siteTrackerNeedsRebuild({
				enabled: false,
				hasTracker: true,
				trackerApiKey: "key",
				apiKey: "key",
			}),
		).toBe(true);
	});
});
