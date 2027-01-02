// Ungrouping clips on the timeline, which gives each file of their recordings its own clip. The Files panel's groups don't change, see FileGroups.js for those

import { addTrack, clipEnd, findById, useGroup } from "./Clips.js";
import { keepFades } from "./Crossfades.js";
import { getClipFiles, getLeadKind, KINDS } from "./Recordings.js";

export function canUngroup(state, clip) {
	return Object.keys(getClipFiles(state, clip)).length > 1;
}

// The nearest track below another with room for all of these clips, or a new one at the bottom
function findTrackBelow(state, trackId, clips) {
	const isFree = ({ id }) => !state.clips.some((other) => other.track === id && clips.some((clip) => other.start < clipEnd(clip) && clipEnd(other) > clip.start));
	const row = state.tracks.findIndex(({ id }) => id === trackId);
	return state.tracks.slice(row + 1).find(isFree) || addTrack(state);
}

// The original clip keeps its leading file, which is the audio if it has any, along with its mix, fades and link. The others begin at the same place on
// tracks below. Clips which shared a track still share one for each kind. Returns how many clips were ungrouped
export function ungroupClips(state, ids) {
	const clips = state.clips.filter((clip) => ids.has(clip.id) && canUngroup(state, clip));
	keepFades(state, clips, () => {
		for (const track of [...new Set(clips.map((clip) => clip.track))]) {
			const together = clips.filter((clip) => clip.track === track);
			const parts = together.map((clip) => ({ clip: clip, files: getClipFiles(state, clip) }));
			for (const kind of KINDS) {
				const sources = parts.filter(({ files }) => files[kind] && getLeadKind(files) !== kind);
				if (sources.length === 0) continue;
				const below = findTrackBelow(state, track, sources.map(({ clip }) => clip)).id;
				for (const { clip, files } of sources) {
					const { name, duration } = findById(state.groups, clip.group);
					const group = useGroup(state, { name: name, files: { [kind]: files[kind] }, duration: duration });
					// Only what changes which part is shown, as the rest is for sound
					const part = { id: state.nextId++, group: group.id, track: below, start: clip.start, offset: clip.offset, duration: clip.duration, volume: 0, pan: 0, kind: kind };
					for (const setting of ["stretch", "reversed"]) if (clip[setting] !== undefined) part[setting] = clip[setting];
					state.clips.push(part);
				}
			}
			for (const { clip, files } of parts) {
				// Keeping the same group means it still sounds continuous with its neighbours
				clip.kind = getLeadKind(files);
				// Sentences need the transcript, so it leaves them as if it was deleted
				delete clip.sentence;
				delete clip.parts;
			}
		}
	});
	return clips.length;
}
