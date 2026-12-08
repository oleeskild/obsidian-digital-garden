/**
 * Whether the site-update tracker has to be torn down and/or recreated.
 * Rebuilding it also remounts every open Publication Center, so it must only
 * happen when the tracker's state actually changes, not on every settings
 * save: the Site tab saves on each keystroke.
 */
export function siteTrackerNeedsRebuild(state: {
	/** Forestry.md is the publish platform and a Garden Key is set. */
	enabled: boolean;
	hasTracker: boolean;
	trackerApiKey: string | null;
	apiKey: string;
}): boolean {
	if (!state.enabled) return state.hasTracker;

	return !state.hasTracker || state.trackerApiKey !== state.apiKey;
}
