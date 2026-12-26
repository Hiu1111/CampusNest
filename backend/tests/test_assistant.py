import json
from pathlib import Path

import pytest

import evaluation.phrases as phrases
from tests.test_api import client

HELD_OUT = json.loads(Path(phrases.__file__).with_name("phrases_held_out.json").read_text())


@pytest.mark.parametrize("case", phrases.PHRASES + HELD_OUT, ids=lambda c: c["text"][:50])
def test_phrases(case):
    request = phrases.request_for(case["text"], case["given"])
    reply = phrases.respond(request, phrases.CAMPUSES, None, phrases.TODAY)
    assert phrases.wrong(case["expect"], reply) == {}


def say(text, before=None):
    """The next turn, sending back what the browser would."""
    body = {"text": text}
    if before:
        body |= {
            "settings": before["settings"],
            "asked": before["ask"],
            "searched": before["action"] in ("search", "compare", "explain"),
        }
    response = client.post("/api/assistant", json=body)
    assert response.status_code == 200, response.text
    return response.json()


def test_a_whole_conversation_keeps_its_context():
    turn = say(
        "I'm starting my master's at NYU Tandon. I have a $1,500 monthly budget, am willing to "
        "live with two roommates, and want to be within 30 minutes of campus by subway."
    )
    assert turn["action"] == "confirm"
    assert turn["summary"] == [
        "New York University, Tandon School of Engineering in Brooklyn, NY",
        "$1,500 a month for you",
        "2 roommates, a bedroom each",
        "Up to 30 min by transit",
    ]
    assert "3 or more bedrooms" in turn["reply"]
    turn = say("yes", turn)
    assert turn["action"] == "search"
    for text in ("Show me cheaper apartments.", "Only show places in Brooklyn."):
        turn = say(text, turn)
        assert turn["action"] == "search"
    turn = say("Increase my commute limit to 45 minutes.", turn)
    assert turn["settings"] == {
        **dict.fromkeys(turn["settings"]),
        "campus_id": "nyu-tandon",
        "max_monthly_budget_cents": 150_000,
        "roommates": 2,
        "max_commute_minutes": 45,
        "travel_mode": "transit",
        "area": "Brooklyn",
        "priority": "cost",
    }
    turn = say("Compare the three best options.", turn)
    assert (turn["action"], turn["compare"]) == ("compare", 3)


def test_an_ambiguous_campus_stops_the_conversation_until_one_is_chosen():
    turn = say("NYU, $1,500, no roommates, 30 min by train")
    assert turn["action"] == "ask" and turn["settings"]["campus_id"] is None
    assert [c["id"] for c in turn["campus_choices"]] == ["nyu-tandon", "nyu-washington-square"]
    turn["settings"]["campus_id"] = "nyu-tandon"
    assert say("", turn)["action"] == "confirm"  # nothing already said is asked again


def test_a_group_budget_waits_for_the_number_of_people():
    turn = say("UConn Storrs, $2,700 a month total")
    assert turn["settings"]["max_monthly_budget_cents"] is None
    assert turn["ask"] == "roommates"
    turn = say("2", turn)
    assert turn["settings"]["max_monthly_budget_cents"] == 90_000
    assert "$2,700 split 3 ways is $900 each" in turn["reply"]


@pytest.mark.parametrize("text", ["asdf qwer", "is it safe?", "what's the weather", "🙂"])
def test_what_it_cannot_read_changes_nothing(text):
    before = {
        "settings": {"campus_id": "nyu-tandon", "max_monthly_budget_cents": 150_000},
        "ask": None,
        "action": "search",
    }
    reply = say(text, before)
    assert reply["action"] == "none"
    assert reply["settings"]["max_monthly_budget_cents"] == 150_000


def test_bad_requests_are_refused():
    for body in (
        {"text": "x" * 501},
        {"text": "hi", "settings": {"roommates": 99}},
        {"text": "hi", "surprise": 1},
    ):
        assert client.post("/api/assistant", json=body).status_code == 422
