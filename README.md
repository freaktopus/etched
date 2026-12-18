<img src="logo.svg" width="72" alt="The Etched logo, an AND gate">

# Etched: neural networks made of logic gates

Say a word, and a circuit made only of logic gates (AND, OR, XOR and so on) works out which word it was and drives a car. The circuit has no multiplications and no decimal numbers. It takes bits in, passes them through gates, and counts votes.

**Try it in the browser:** [Voice race](https://freaktopus.github.io/etched/race) · [Draw a digit](https://freaktopus.github.io/etched/digits) · [Read the blog](https://freaktopus.github.io/blog/logic-gate-networks/)

![The voice race: the car in its tunnel, below it all gates in 3D and the sound bits, the circuit on the right, and a strip with verdict, votes and accuracy](docs/voice-race.png)

I'm less interested in claiming a breakthrough and more interested in exploring what becomes possible when we rethink how neural networks compute.

The race listens for four Nepali words. A button switches it to English (left, right, speed, slow).

| Word | Meaning | The car |
|---|---|---|
| baya (बायाँ) | left | moves one lane left |
| daya (दायाँ) | right | moves one lane right |
| chito (छिटो) | fast | speeds up one step |
| susto (सुस्तो) | slow | slows down one step |
| nothing | any other sound | does nothing |

The Nepali circuit has only ever heard my voice. You can [train it on yours](#train-it-on-your-voice).

## Run it on your computer

```
git clone https://github.com/freaktopus/etched
cd etched
python3 recorder/server.py
```

- Race: http://127.0.0.1:8766/race
- Draw a digit: http://127.0.0.1:8766/digits
- Record your own clips: http://127.0.0.1:8766

It needs Python and nothing else. Your voice never leaves the computer, here or on the website. The pages load their 3D graphics and fonts from the internet. The website also counts views and likes with [Abacus](https://abacus.jasoncameron.dev), a free counter; a copy on your own computer counts nothing.

## The whole idea in one picture

```
 your voice      cut out       line up        picture of        3,840        48,000         count         car
 microphone  ->  one word  ->  the start  ->  the sound    ->   bits    ->   gates     ->   votes    ->   moves
                 (1 second)    at 0.2 s       32 x 40           0 or 1       6 layers       5 words
```

Everything up to the 3,840 bits is ordinary sound processing. From the bits onward it is pure logic, which is the part that could become a real chip.

## How it was built

### 1. Record the words

`recorder/` is a small web page that listens all the time and keeps the last 4 seconds in memory. When the sound rises above a trigger line (3.5 times louder than the room), it looks back to find where the word really began, waits for 0.26 s of quiet, and saves exactly one second with the word in the middle.

The circuit was trained on 60 clips of each command and 310 clips of "nothing", all from one speaker.

### 2. Line up the words

The wiring of the circuit never moves, so a word that starts early lights up different inputs from the same word starting late. In the clips, words started anywhere from 0.04 to 0.26 s. `line_up` slides each clip so the sound always starts at 0.2 s.

### 3. Turn sound into 3,840 bits

`voice/features.py` does this:

1. Take 32 short slices of the clip, each 25 ms long. 20 of them sit close together (8 ms apart) at the start of the word, because baya and daya differ only there. The other 12 are 44 ms apart and cover the rest.
2. For each slice, measure how loud the sound is in 40 pitch bands, from 40 to 8,000 Hz. That gives a picture of 32 x 40 = 1,280 numbers.
3. Scale each band by its usual level in the training clips.
4. Ask three yes/no questions about each number: is it above the low, the middle, the high threshold? That gives 1,280 x 3 = **3,840 bits**.

### 4. Build a network out of gates

- 6 layers of 8,000 gates, so 48,000 gates.
- Each gate has two inputs. Which two is picked at random once, and never changes. In the first layer both inputs are close together in time and pitch, so a gate compares neighbouring bits of sound.
- Two bits can be combined in exactly 16 ways, so there are 16 possible gates. A gate's number, written in binary, is its truth table: gate 1 is `0001` (AND), gate 6 is `0110` (XOR), gate 7 is `0111` (OR).
- The last layer is split into 5 groups of 1,600 gates, one group per word. Each group counts its 1s, and the word with the most votes wins.

### 5. Train it

Training only decides **which of the 16 gates** each position becomes.

You can't learn smoothly by swapping whole gates, so during training each gate is a blend of all 16, controlled by 16 scores (768,000 scores in total). Every gate can be written as `c0 + ca*a + cb*b + cab*a*b`, which also works between 0 and 1, so the usual learning method (gradient descent) applies:

1. Show the network 128 clips.
2. See how wrong the votes are.
3. Nudge every score in the direction that would have helped.
4. Repeat 900 times.

Every gate starts out as "pass input A straight through", so the signal reaches the end from the first step.

With so few clips, each one is changed a little every time it is used: moved by up to 30 ms, spoken up to 12% faster or slower, made louder or quieter, and mixed with noise.

The recorded "nothing" clips are almost all silent, so the network could cheat by learning "loud means command". To block that, half of the "nothing" examples are loud fakes: words played backwards, half of one word joined to half of another, claps and hums.

`voice/train.py` does all this with NumPy alone, with no PyTorch and no GPU. Four training runs side by side took about 9 minutes on a laptop.

### 6. Freeze it

After training, each position keeps only its highest-scoring gate. The model is now just a list: gate number, input A, input B. Running it needs whole numbers only:

```python
output = (gate >> (3 - 2*a - b)) & 1
```

A plain-Python version of the frozen circuit gave exactly the same votes as the trained network on 600 sounds (all 550 clips plus 50 fakes).

### 7. Remove what isn't needed

| | Gates |
|---|---|
| In the trained circuit | 48,000 |
| Affect a vote | 40,109 |
| ... of those, only pass a signal on, so they are just wires | 34,449 |
| **Real gates left** | **5,660** |

The vote counter is not in this table. Built from plain adders, it would take about 40,000 more gates.

### 8. Put it in a web page

`voice/circuit.js` repeats steps 2, 3 and 6 in JavaScript. `voice/check.mjs` runs every recording through both versions and confirms that all bits and votes are identical.

The race has lanes instead of free steering because a spoken command takes about a second. The traffic always leaves a way through: a simulated driver whose commands arrive 1.3 s late never crashes.

The race takes place on a chip with its lid off, rolled up like a tunnel: bare silicon for ground, silver bond wires overhead, a silicon wafer on the horizon. When a word is heard, its signal runs ahead through the tunnel, 24 m for each layer. **Every tile that lights up is a real gate that gave a 1.**

The circuit on the right is the real wiring too. It shows one word's votes at a time; scroll to zoom, drag to move, click a gate to see only what feeds it.

Below the race, the **3D view** shows all 48,000 gates at once, one sheet per layer, and **Sound bits** shows the 3,840 bits of the last word. The strip at the bottom has the verdict, the votes, the accuracy and what the circuit was trained on.

### The digit page

`viewer/` holds the first circuit, which reads a digit drawn on 8 by 8 pixels. Every square you click becomes a 1. When you let go, the signal runs through the circuit on the left and through all 12,000 gates in the 3D view on the right. The answer is the digit with the most votes. It read 339 of 360 digits right (94.2%) that were not in its training data.

![The digit page: the circuit on the left, all gates in 3D on the right, and below them the drawing pad, the verdict, the votes and the accuracy](docs/digits.png)

### Sounds

All sounds are made live in `voice/sound.js`; there are no audio files. When a word runs through the circuit, each layer plays one note, higher when more of its gates are on. While the car drives there is music: a hum that follows the speed, a chord over it, and a beat that gets faster with the car.

The microphone must not take the game for a word. So at the start the page plays a short sound and checks whether the microphone hears it:

- **Headphones:** everything plays.
- **Speakers:** the music loses its drums and its steady notes stay about as quiet as the room. Its rhythm moves above 9 kHz: you hear that, but the circuit does not, because the microphone sound is cut off at 8 kHz. The gates only tick. A tick lasts under 0.03 s, and a word must be loud for 0.06 s to count. During longer sounds (a crash, a new lap) the page stops listening for about a second.

The page does this without saying so. If you change between the two, turn the sound off and on, and it checks again.

## How well it works

Training a circuit and testing it on the same clips would prove nothing. So the clips were split into three parts, keeping clips from the same recording run together. Three networks were trained, each without one part, and each was scored on the part it had never heard.

| True word | heard baya | daya | chito | susto | nothing |
|---|---|---|---|---|---|
| **baya** | **43** | 15 | 0 | 1 | 1 |
| **daya** | 9 | **51** | 0 | 0 | 0 |
| **chito** | 0 | 0 | **60** | 0 | 0 |
| **susto** | 0 | 0 | 0 | **59** | 1 |
| **nothing** | 3 | 0 | 1 | 3 | **303** |

- **Commands right: 213 of 240 (89%).** The circuit in the race is trained on all the clips, so it has no test score of its own.
- **baya and daya are the weak spot:** 24 of the 27 mistakes are one taken for the other.
- **Loud sounds that aren't commands:** about 24% of the fakes still set off a command.

## What was tried, and what helped

Small trials, trained on 20 clips per word and scored on the same 79 commands. One clip is worth 1.3%, so small differences mean little.

| Change | Commands right |
|---|---|
| Random wiring in the first layer | 82% |
| Local wiring in the first layer | 85% |
| Local wiring, softer voting (tau 60 instead of 30) | 86% |
| The same, **with words lined up** | **90%** |

Full tests, trained on 40 clips per word and scored on all 240 commands:

| Change | Commands right | baya/daya right |
|---|---|---|
| Words lined up | 86% | 90 of 120 |
| Plus a closer look at the start, speed changes, and smaller steps at the end | **89%** | **94 of 120** |

Two lessons:

- **The words matter more than the circuit.** Standard classifiers with no gates stop at about 90% on baya/daya (up to 108 of 120), so two words that sound alike are hard for everyone. The circuit gets 94 of 120, so it also loses something of its own there.
- **More of the same clips won't help either.** With a standard classifier, accuracy on that pair stops rising at about 20 clips per word.

## The English version

The English button loads a second circuit, for **left, right, speed** and **slow**. It has the same size and the same kind of gates. What differs is the training:

- **Voices:** not mine, but 8,702 one-second clips from thousands of people, cut out of read sentences. They come from the [Multilingual Spoken Words Corpus](https://huggingface.co/datasets/MLCommons/ml_spoken_words) by MLCommons (CC-BY 4.0). `voice/get_english.py` picks them out.
- **"Nothing":** about 2,100 other English words, the sound of my room, my Nepali words, and the same loud fakes as before.
- **Equal loudness:** every clip is turned up or down until its loudest moment is the same, because strangers speak at very different volumes. On a small ordinary network this raised commands right from 81% to 88%.
- **Evenly spaced slices:** the close look at the start of the word was for baya and daya. Here it made no clear difference.

The score is for the exact circuit in the race, on people it never trained on:

| True word | heard left | right | speed | slow | nothing |
|---|---|---|---|---|---|
| **left** | **197** | 8 | 2 | 0 | 29 |
| **right** | 20 | **174** | 1 | 0 | 30 |
| **speed** | 0 | 0 | **88** | 1 | 7 |
| **slow** | 0 | 0 | 1 | **82** | 9 |
| **other words** | 65 | 65 | 69 | 101 | **725** |

- **Commands right: 541 of 649 (83%).** This test is harder than the Nepali one: the voices are strangers, not the person it learned from.
- **Other English words set it off 29% of the time.** All of them start with L, R or S, because that is what the downloaded files hold, so words starting with other letters are mostly untested.

## Known limits

- Nepali: one speaker, one microphone, and all command clips from one sitting. Other voices and rooms are untested.
- English: scored on recordings only, not yet through a real microphone.
- The setup was chosen using some of the same clips it was scored on, so 89% may be slightly optimistic.
- The circuit has not been built in hardware. The sound processing before the bits (step 3) still uses decimal numbers.

## Next

Replace daya with **dahine** (दाहिने), which sounds much less like baya (not tested yet), and record "nothing" clips with real talking in them. The recorder already has a place for dahine.

## Train it on your voice

You need a computer with a microphone, Python with NumPy (`pip install numpy`), and Node.js for the last check.

1. **Record.** Run `python3 recorder/server.py`, open http://127.0.0.1:8766 and say each word when the page asks. Do at least 50 clips of each command and 120 of "nothing", in three or more rounds, because the test keeps every round together. Talk normally in some of the "nothing" rounds. The clips are saved in `voice_data/`, which git ignores, so they stay with you.
2. **Train and test.** About 20 minutes on a laptop:

   ```
   cd voice
   python3 train.py test tau60-stretch-lined 90    # the honest score, saved in scores.json
   python3 train.py final tau60-stretch-lined 90   # train on every clip, freeze the gates, save the circuit
   python3 export.py                               # hand the new circuit to the race page
   node check.mjs                                  # the page and Python agree on every clip
   ```

3. **Drive.** Open http://127.0.0.1:8766/race again. The car now runs on your circuit.

`test` and `final` overwrite my scores and my circuit; `git checkout .` brings them back. `python3 train.py check` tests the training maths, and `node check_race.mjs` shows that every race can be won by voice.

**Other words:** edit `CLASSES` in `voice/train.py` (order: left, right, faster, slower, nothing) and the Nepali spellings in `WORDS` in `voice/index.html`. New words also need a line in `recorder/server.py` and `recorder/index.html`.

### The English circuit

```
python3 get_english.py FOLDER                   # pick the clips out of the downloaded archives (needs ffmpeg; the file says which archives)
python3 train_en.py try even-tau60 3000         # train it (about 18 minutes)
python3 train_en.py final even-tau60            # score it once on unheard people, freeze, prune, save
python3 export.py en
node check.mjs en
```

### The website

GitHub builds and publishes the site after every push to `main` (`.github/workflows/pages.yml`). To build the same folder yourself:

```
python3 make_site.py _site
```

## What is where

| File | What it does |
|---|---|
| `recorder/` | the recording page, the word detector (`listen.js`), and the server for all pages |
| `voice/features.py` | one second of sound to 3,840 bits |
| `voice/train.py` | the gate network: training, testing, freezing, pruning |
| `voice/get_english.py`, `train_en.py` | picking the English clips, training the English circuit |
| `voice/index.html` | the race page, in both languages |
| `voice/circuit.js`, `race.js` | the circuit in JavaScript, the rules of the game |
| `voice/track.js`, `sound.js` | the 3D tunnel of the race, the sounds |
| `voice/clips_en/` | a few English clips to try without a microphone |
| `viewer/index.html` | the digit page |
| `viewer/shared.css`, `shared.js` | what both pages share: the look, vote bars, facts, credit, views and likes |
| `viewer/schematic.js`, `network3d.js` | the circuit drawing and the 3D view, used by both pages |
| `make_site.py` | puts both pages into one folder for the website |
| `etched_voice_circuit.json` | the finished Nepali circuit: every gate and its wiring |
| `etched_voice_features.json` | everything needed to turn a recording into the same bits |
| `etched_voice_en_*` | the same two files for the English circuit |
| `etched_digits_circuit.json`, `etched_phase1.ipynb` | the digit circuit and the notebook that trained it |

Not in this repository: my own voice recordings, the 385 MB of English clips (`get_english.py` can make them again), and the trained scores from before freezing.

## Credit

© 2026 Sanjay Pahari. Affiliated with Ampixa.

The gate-learning idea comes from published research: [Deep Differentiable Logic Gate Networks](https://arxiv.org/abs/2210.08277) (Petersen and others, 2022). The English clips are from the Multilingual Spoken Words Corpus by MLCommons, CC BY 4.0; what was changed is in `voice/clips_en/CREDITS.txt`.
