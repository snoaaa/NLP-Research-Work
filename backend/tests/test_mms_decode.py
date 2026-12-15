from app.mms_engine import ctc_greedy

VOCAB = {"n": 0, "j": 1, "o": 2, "k": 3, "|": 4, "[UNK]": 5, "[PAD]": 6}
ID2TOK = {i: t for t, i in VOCAB.items()}


def test_collapses_repeats_and_drops_blanks():
    # n n [PAD] j o o [PAD] o k  -> "njook": a blank between two 'o' keeps a real double letter
    ids = [0, 0, 6, 1, 2, 2, 6, 2, 3]
    assert ctc_greedy(ids, ID2TOK, 6, 5) == "njook"


def test_word_delimiter_becomes_space_and_unk_is_dropped():
    assert ctc_greedy([1, 2, 4, 5, 3], ID2TOK, 6, 5) == "jo k"


def test_all_blank_is_empty():
    assert ctc_greedy([6, 6, 6], ID2TOK, 6, 5) == ""
