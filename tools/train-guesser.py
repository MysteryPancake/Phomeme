"""Learns how English spelling sounds from data/mixing/cmudict.dict, and writes data/mixing/spelling.txt for scripts/mixing/Guesser.js.

python tools/train-guesser.py
	Only needed again if the dictionary or this script changes. Takes about half a minute
python tools/train-guesser.py --hide 20 tests/tmpref
	Leaves out every 20th word, and writes them to hidden.txt beside the result. tests/guesser/ uses those to measure how good it is

First, each letter is matched with the phonemes it makes, such as "ph" being p:F and h:nothing. Those pairs are called units. Then it
counts which units follow each other, like predicting the next word of a sentence (a Kneser-Ney model). Stress is ignored.

The first line of the result lists the units as letter:PHONE,PHONE. Each is written as one character after that, from FIRST onwards in the
same order, skipping ^ and $ (the start and end of a word) and 127 to 160. Each other line is some units, a space, how unlikely it is that what follows isn't on this line, then
pairs of a unit which could follow and how unlikely that is. Those are characters too, see "encode"
"""

import argparse
import math
import re
import zlib
from collections import defaultdict
from pathlib import Path

DATA = Path(__file__).parent.parent / "data" / "mixing"
FIRST = 33
LONGEST = 7  # Units in a row, including the one being predicted
STEPS = 8  # How finely likelihoods are written down
PRUNE = 0.7  # Anything which makes less difference than this is left out, to make the file smaller
ROUNDS = 6
SAMPLE = 5  # Only every fifth word is used to learn which phonemes each letter makes, as that's the slowest part
START, END = "^", "$"


def read_words():
	words = defaultdict(list)
	for line in (DATA / "cmudict.dict").read_text("utf8").splitlines():
		name, *phones = line.split("#")[0].split()
		name = re.sub(r"\(\d+\)$", "", name)
		phones = tuple(re.sub(r"\d$", "", phone) for phone in phones)
		# Words without vowels are mostly abbreviations
		if re.fullmatch(r"[a-z][a-z']*", name) and re.search("[aeiouy]", name) and phones not in words[name]:
			words[name].append(phones)
	return {name: found for name, found in words.items() if found}


# Every way to match letters with phonemes, where each letter makes up to two. "chances" has the chance of each
def get_steps(word, phones, chances):
	for i, letter in enumerate(word):
		for j in range(len(phones) + 1):
			for size in range(min(2, len(phones) - j) + 1):
				unit = (letter, phones[j:j + size])
				chance = chances.get(unit, 0) if chances else (0.1 if size == 0 else 1 if size == 1 else 0.05)
				if chance > 0:
					yield i, j, size, unit, chance


def learn_chances(pairs):
	chances = None
	for _ in range(ROUNDS):
		counts = defaultdict(float)
		for word, phones in pairs:
			steps = list(get_steps(word, phones, chances))
			width = len(phones) + 1
			forward = [[0.0] * width for _ in range(len(word) + 1)]
			backward = [[0.0] * width for _ in range(len(word) + 1)]
			forward[0][0] = backward[-1][-1] = 1.0
			for i, j, size, _, chance in steps:
				forward[i + 1][j + size] += forward[i][j] * chance
			total = forward[-1][-1]
			if total == 0:
				continue
			for i, j, size, _, chance in reversed(steps):
				backward[i][j] += backward[i + 1][j + size] * chance
			for i, j, size, unit, chance in steps:
				counts[unit] += forward[i][j] * chance * backward[i + 1][j + size] / total
		whole = sum(counts.values())
		# Very rare ones are mistakes or abbreviations
		chances = {unit: count / whole for unit, count in counts.items() if count > 2}
	return chances


def align(word, phones, chances):
	best = {(0, 0): (0.0, None, None)}
	for i, j, size, unit, chance in get_steps(word, phones, chances):
		if (i, j) not in best:
			continue
		cost = best[i, j][0] - math.log(chance)
		place = (i + 1, j + size)
		if place not in best or cost < best[place][0]:
			best[place] = (cost, (i, j), unit)
	place = (len(word), len(phones))
	units = []
	while place in best and best[place][1] is not None:
		_, place, unit = best[place]
		units.append(unit)
	return units[::-1]


# The chance of each unit after each context, as [{ context: { unit: chance } }] for each length of context
def count_runs(sequences):
	counts = [defaultdict(lambda: defaultdict(int)) for _ in range(LONGEST)]
	for units in sequences:
		for i in range(1, len(units)):
			for size in range(min(i, LONGEST - 1) + 1):
				counts[size][units[i - size:i]][units[i]] += 1
	# Shorter contexts count how many different units come before them instead, except at the start of a word
	for size in range(LONGEST - 1):
		kept = {context: found for context, found in counts[size].items() if context[:1] == START}
		spread = defaultdict(lambda: defaultdict(int))
		for context, found in counts[size + 1].items():
			for unit in found:
				spread[context[1:]][unit] += 1
		counts[size] = {**spread, **kept}
	return counts


def get_chances(counts, units):
	chances = []
	for size, contexts in enumerate(counts):
		values = [count for found in contexts.values() for count in found.values()]
		once, twice = values.count(1), values.count(2)
		discount = once / (once + 2 * twice) if once else 0.5
		level = {}
		for context, found in contexts.items():
			total = sum(found.values())
			rest = discount * len(found) / total
			get_shorter = (lambda unit: 1 / len(units)) if size == 0 else chances[size - 1][context[1:]].get
			level[context] = {unit: (count - discount) / total + rest * get_shorter(unit) for unit, count in found.items()}
		chances.append(level)
	return chances


# From likely to unlikely, as a character from "!" to "~"
def encode(chance):
	return chr(FIRST + max(0, min(93, round((1 - math.log(max(chance, 1e-9))) * STEPS))))


def write(path, units, counts, chances):
	lines = [" ".join(f"{letter}:{','.join(phones)}" for letter, phones in units)]
	total = 0
	for size, contexts in enumerate(chances):
		for context, found in sorted(contexts.items()):
			shorter = chances[size - 1][context[1:]] if size > 0 else {}
			kept = {unit: chance for unit, chance in found.items() if size < 2 or counts[size][context][unit] * abs(math.log(chance / shorter[unit])) > PRUNE}
			if not kept:
				continue
			left = max(1e-4, 1 - sum(kept.values())) / max(1e-4, 1 - sum(shorter.get(unit, 0) for unit in kept))
			total += len(kept)
			lines.append(f"{context} {encode(left)}{''.join(unit + encode(chance) for unit, chance in sorted(kept.items(), key=lambda pair: -pair[1]))}")
	path.write_text("\n".join(lines) + "\n", "utf8", newline="\n")
	data = path.read_bytes()
	print(f"{path}: {len(units)} units, {total} runs, {len(data) / 1e6:.1f} MB, {len(zlib.compress(data)) / 1e6:.1f} MB compressed")


def main():
	parser = argparse.ArgumentParser()
	parser.add_argument("--hide", nargs=2, metavar=("EVERY", "FOLDER"))
	options = parser.parse_args()
	words = read_words()
	folder = DATA
	if options.hide:
		every, folder = int(options.hide[0]), Path(options.hide[1])
		folder.mkdir(parents=True, exist_ok=True)
		hidden = [name for name in words if zlib.crc32(name.encode()) % every == 0]
		(folder / "hidden.txt").write_text("\n".join(hidden) + "\n", "utf8", newline="\n")
		for name in hidden:
			del words[name]
		print(f"{len(hidden)} words hidden")
	pairs = [(name, phones) for name, found in words.items() for phones in found]
	chances = learn_chances(pairs[::SAMPLE])
	aligned = [units for units in (align(word, phones, chances) for word, phones in pairs) if units]
	print(f"{len(aligned)} of {len(pairs)} pronunciations used")
	uses = defaultdict(int)
	for sequence in aligned:
		for unit in sequence:
			uses[unit] += 1
	units = [(START, ()), (END, ())] + sorted(uses, key=lambda unit: (-uses[unit], unit))
	# The start and end keep their own characters, and nothing else can have them
	symbols = [chr(code) for code in [*range(FIRST, 127), *range(161, 1000)] if chr(code) not in START + END]
	names = {unit: symbols[i] for i, unit in enumerate(units[2:])}
	counts = count_runs([START + "".join(names[unit] for unit in sequence) + END for sequence in aligned])
	write(folder / "spelling.txt", units[2:], counts, get_chances(counts, units))


main()
