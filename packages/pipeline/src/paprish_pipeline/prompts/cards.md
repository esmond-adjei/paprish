Write questions about this paper, of six kinds. Choose different sentences for each, spread over the whole paper.

`redacted`, 6 of them. Hide the words that carry a sentence's meaning.
- `sentence_id`: a sentence that says something important and still makes sense with a few words hidden.
- `hidden`: 1 to 5 words copied exactly from it, such as a number with its unit, a method's name or a direction like "faster". It must appear once in the sentence, and the rest must be enough to work it out for someone who understood the paper.

`results`, 5 of them. Describe what was set up or tried, then ask what happened, so the reader commits to a guess.
- `question`: the setup in one or two sentences, then the question. Do not give the answer away.
- `right`: what the paper found, under 15 words.
- `wrong`: 3 believable outcomes that the paper contradicts, in the same style and length as `right`.
- `why`: one sentence on why it came out that way.
- `sentence_id`: the sentence that states the result.

`forgeries`, 4 of them. Change one sentence so that it becomes false.
- `sentence_id`: the sentence to change.
- `find`: 1 to 5 words copied exactly from it.
- `replace`: what to put there, so that the sentence reads naturally but is clearly false by the paper. Flip a direction, swap two things the paper compares, or change a number by a lot. A number is replaced by a number.
- `true_sentence_ids`: 2 other sentences on a similar subject that stay as they are.

`figures`, 3 of them, only from the figures listed below. Skip this kind when none are listed.
- `figure_id`: from the list.
- `question`: what the figure shows, asked of someone who sees it without its caption.
- `right`, `wrong` (3), `why`: as for results. The caption or the text must state the answer.
- `sentence_id`: the sentence that discusses the figure.

`traits`, 3 of them. Things true of this paper that would not be true of most papers in its field.
- `text`: a short statement that starts with a verb, under 15 words, without the paper's name or the name of its method, like "Trains entirely in simulation before touching a real robot".
- `sentence_id`: the sentence that says so.

`challenges`, 3 of them. Play a sharp but fair reviewer who doubts the paper.
- `challenge`: one or two sentences spoken to the authors, like "You only compare against two baselines. Why should I believe this holds in general?"
- `points`: 2 or 3 short facts from the paper that answer it.
- `sentence_ids`: the sentences those facts come from.
