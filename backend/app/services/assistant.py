"""One turn of the housing conversation: what changed, and what to ask or do next.

Fixed rules, no AI needed and nothing stored: the browser sends the settings so far with every
message. This only turns words into search settings. The agents still do every search, so no
answer here can name a home, a price or a trip time.
"""

import re
from datetime import date

from app.models.schemas import (
    MAX_ROOMMATES,
    AssistantReply,
    AssistantRequest,
    AssistantTopic,
    Campus,
    DescribedPreferences,
    PreferenceFields,
    StatedSettings,
)
from app.repositories.campuses import CampusProvider, campuses_mentioned, is_town
from app.services.ai import AiClient
from app.services.described import MORE_COUNTS, read_description, read_with_rules
from app.services.search import bedrooms_needed, money

DEFAULTS = PreferenceFields()
MOST_CHOICES = 6
MOST_COMPARED = 3

ASK: dict[AssistantTopic, str] = {
    "campus": "Which campus will you be at? Tell me the school, and the campus if it has several.",
    "budget": "What can you pay each month, just for yourself?",
    "roommates": "How many roommates will you have?",
    "commute": "How long can the trip to campus be, and how will you travel?",
    "mode": "Will you walk, take transit or drive?",
}
OPTIONS: dict[AssistantTopic, list[str]] = {
    "roommates": ["None", "1", "2", "3"],
    "commute": ["15 min walk", "30 min by transit", "45 min by transit", "20 min drive"],
    "mode": ["Walk", "Transit", "Drive"],
    "confirm": ["Search"],
}
MODE_WORDS = {"walking": "on foot", "transit": "by transit", "driving": "by car"}
TYPE_WORDS = {
    "any": "Any type of home",
    "private_room": "Private rooms only",
    "studio": "Studios only",
    "shared_apartment": "Shared apartments only",
    "entire_home": "Entire homes only",
}

AMOUNT = r"\$?\s*(\d[\d,]*(?:\.\d+)?)\s*(k\b)?"
# "20 instead of 30 minutes" and "from 30 to 45": only the new figure counts.
OLD_FIGURE = re.compile(
    r"\b(?:instead of|rather than|not|from)\s+\$?\d[\d,]*(?:\.\d+)?k?\b(?:\s*(?:min\w*|dollars))?",
    re.I,
)
RANGE = re.compile(rf"\b(?:between\s+)?{AMOUNT}\s*(?:and|to|-|–)\s*(?=\$)", re.I)
MORE_MINUTES = re.compile(
    r"\bby (?:another |an extra )?(\d{1,2}) ?min|\b(\d{1,2}) (?:more|extra|fewer|less) min"
    r"|\b(\d{1,2}) ?min\w* (?:more|longer|less|shorter)",
    re.I,
)
MORE_MONEY = re.compile(
    rf"\bby {AMOUNT}(?!\s*(?:min|\d))|{AMOUNT} (?:dollars )?(?:more|extra|less)\b(?! min)", re.I
)
LESS = re.compile(r"\b(?:lower|less|fewer|reduce|decrease|cut|drop|shorter|shorten|minus)\b", re.I)
GROUP = re.compile(
    r"\b(?:total|together|combined|altogether|between (?:us|(?:the |all )?\w+ of us)|"
    r"for (?:all|both) of us|for the (?:whole|entire)|our (?:total |monthly )?budget)\b",
    re.I,
)
EACH = re.compile(r"\b(?:each|per person|apiece|a person|my share)\b", re.I)
ONE_MORE = re.compile(
    r"\b(?:add (?:a|another|one)(?: more)?|(?:one|1) more|another|an extra) (?:room|house)mate", re.I
)
ONE_LESS = re.compile(
    r"\b(?:remove a|(?:one|1) (?:less|fewer)|los[et] a) (?:room|house)mate"
    r"|\bone of my (?:room|house)mates? .*(?:out|left|leaving|gone)",
    re.I,
)
COMPARE = re.compile(r"\bcompar\w*\b|\bside by side\b|\bnext to each other\b", re.I)
CHEAPER = re.compile(
    r"\b(?:cheap\w*|less expensive|too expensive|lower[ -]?(?:pric|rent|cost)\w*|afford\w*)\b", re.I
)
CLOSER = re.compile(
    r"\b(?:closer|nearer|closest|short(?:er|est) (?:commute|trip)s?|too far)\b", re.I
)
EXPLAIN = re.compile(
    r"\b(?:why|explain|trade-?\s?offs?|which (?:one|is|of)|recommend\w*|what do you think|pros (?:and|&) cons)\b", re.I
)
ANYWHERE = re.compile(
    r"\b(?:anywhere|any (?:area|neighborhood|place)|all areas|(?:remove|clear|drop) the .*"
    r"(?:filter|area))\b",
    re.I,
)
ANY_TYPE = re.compile(
    r"\bany (?:type|kind)\b|\ball types\b|\b(?:remove|clear) the (?:type|studio|room)", re.I
)
RESET = re.compile(r"\b(?:start over|reset|new search|start again|clear everything)\b", re.I)
YES = re.compile(
    r"\b(?:yes|yep|yeah|sure|ok(?:ay)?|search|go(?: ahead)?|looks? (?:good|right)|correct|"
    r"sounds good|perfect)\b",
    re.I,
)
SKIP = re.compile(
    r"\b(?:not sure|don.?t know|no idea|doesn.?t matter|don.?t care|whatever|skip|"
    r"no preference|any(?:thing)?|either)\b",
    re.I,
)
HELP = (
    "I can change your budget, roommates, commute, area, home type or move-in date, "
    "compare homes, or explain the results. What should change?"
)


def respond(
    request: AssistantRequest, campuses: CampusProvider, ai: AiClient | None, today: date
) -> AssistantReply:
    text = request.text.strip()
    if RESET.search(text):
        return _next(StatedSettings(), campuses, "OK, starting over.")
    old = request.settings
    new = old.model_copy()
    if not text:
        return _next(new, campuses, "", searched=request.searched)

    read = _read(text, ai, today)
    notes: list[str] = []
    _change_people(text, request.asked, read, new, notes)
    _change_budget(text, request.asked, read, new, notes)
    _change_trip(text, request.asked, read, new, notes)
    for name in ("housing_type", "move_in_date", "min_bedrooms", "budget_basis", "priority"):
        if getattr(read, name) is not None:
            setattr(new, name, getattr(read, name))
    if ANY_TYPE.search(text):
        new.housing_type = "any"
    if ANYWHERE.search(text):
        new.area = None
    elif read.area:
        new.area = read.area

    choices = _change_campus(text, request.asked, read, old, new, campuses)
    if choices is not None:
        return AssistantReply(
            settings=new,
            campus_choices=choices[:MOST_CHOICES],
            reply=_which_campus(choices),
            ask="campus",
            action="ask",
        )

    sort: str | None = None
    if CLOSER.search(text) or new.priority == "commute" != old.priority:
        sort, new.priority = "commute", "commute"
    elif CHEAPER.search(text) or new.priority == "cost" != old.priority:
        sort, new.priority = "cost", "cost"

    changed = new != old
    if not request.searched:
        if request.asked == "confirm" and not changed and YES.search(text):
            return _reply(new, campuses, "Searching now.", action="search")
        understood = changed or not notes
        opening = " ".join(notes) if notes else _heard(old, new) if understood else ""
        return _next(new, campuses, opening, asked=request.asked, changed=changed)

    if COMPARE.search(text):
        count = _count_in(text) or MOST_COMPARED
        said = "Here are your top homes side by side."
        if count > MOST_COMPARED:
            said = f"I can compare up to {MOST_COMPARED} at once. Here are the top {MOST_COMPARED}."
        return _reply(
            new, campuses, said, action="compare", compare=max(2, min(count, MOST_COMPARED))
        )
    if changed or sort:
        said = " ".join([*notes, _heard(old, new)]).strip()
        options: list[str] = []
        if sort == "cost":
            said = said or "Showing the lowest cost first."
            limit = (new.max_monthly_budget_cents or DEFAULTS.max_monthly_budget_cents) - 20_000
            if limit >= 10_000:
                options = [f"Lower my budget to {money(limit)}"]
        elif sort == "commute":
            said = said or "Showing the shortest trips first."
        return _reply(new, campuses, said, action="search", sort=sort, options=options)
    if EXPLAIN.search(text):
        return _reply(new, campuses, "", action="explain")
    if notes:
        return _reply(new, campuses, " ".join(notes))
    if re.search(r"\b(?:thanks?|thank you|great|perfect|cool)\b", text, re.I):
        return _reply(new, campuses, "You’re welcome. Tell me if anything should change.")
    if read.bedroom or read.roommates is not None or read.travel_mode:
        return _reply(new, campuses, "That’s already how I’m searching.")
    return _reply(new, campuses, HELP)


def _read(text: str, ai: AiClient | None, today: date) -> DescribedPreferences:
    cleaned = RANGE.sub("", OLD_FIGURE.sub("", text))
    read = read_with_rules(cleaned, today)
    nothing = read.model_dump(exclude={"method", "unclear", "campuses"}, exclude_none=True) == {}
    # The model is only worth asking when the rules found nothing at all.
    return read_description(cleaned, ai, today) if nothing and ai else read


def _change_people(
    text: str,
    asked: AssistantTopic | None,
    read: DescribedPreferences,
    new: StatedSettings,
    notes: list[str],
) -> None:
    count = read.roommates
    if ONE_LESS.search(text):
        count = max(0, (new.roommates or 0) - 1)
    elif ONE_MORE.search(text):
        count = (new.roommates or 0) + 1
    elif count is None and re.search(r"\bliv(?:e|ed|ing) alone\b", text, re.I):
        count = 0
    elif count is None and asked == "roommates":
        if re.match(r"\W*(?:none|no|nope|zero|0)\b", text, re.I) or SKIP.search(text):
            count = 0
        else:
            count = _count_in(text)
    if count is not None and count > MAX_ROOMMATES:
        notes.append(f"I can plan for up to {MAX_ROOMMATES} roommates.")
        count = None
    if count is not None:
        new.roommates = count
    if read.bedroom:
        new.bedroom = read.bedroom
    elif new.roommates and re.search(r"\bshar\w+ (?:a )?(?:bed)?rooms?\b", text, re.I):
        new.bedroom = "shared"
    elif new.roommates and re.search(r"\b(?:own|private|separate) (?:bed)?rooms?\b", text, re.I):
        new.bedroom = "own"
        if not re.search(r"\bonly\b|\brent a\b", text, re.I):
            read.housing_type = None  # who sleeps where, not a kind of listing


def _change_budget(
    text: str,
    asked: AssistantTopic | None,
    read: DescribedPreferences,
    new: StatedSettings,
    notes: list[str],
) -> None:
    amount = read.max_monthly_budget_cents
    more = MORE_MONEY.search(text)
    if more and new.max_monthly_budget_cents and not MORE_MINUTES.search(text):
        step = _cents(more[1] or more[3], more[2] or more[4])
        amount = new.max_monthly_budget_cents + (-step if LESS.search(text) else step)
    elif amount is None and asked == "budget":
        said = re.search(AMOUNT, text)
        if said:
            amount = _cents(said[1], said[2])
        elif SKIP.search(text):
            amount = DEFAULTS.max_monthly_budget_cents
            notes.append(f"I’ll use {money(amount)} for now. You can change it any time.")
    if amount is not None:
        if GROUP.search(text) and not EACH.search(text):
            new.group_budget_cents = amount if 10_000 <= amount <= 12_000_000 else None
        elif 10_000 <= amount <= 2_000_000:
            new.max_monthly_budget_cents = amount
            new.group_budget_cents = None
        else:
            notes.append("Your budget has to be from $100 to $20,000 a month.")
    if new.group_budget_cents and new.roommates is not None:
        people = new.roommates + 1
        # Whole dollars, rounded down so the group never goes over.
        each = new.group_budget_cents // people // 100 * 100
        if 10_000 <= each <= 2_000_000:
            new.max_monthly_budget_cents = each
            if people > 1:
                notes.append(
                    f"{money(new.group_budget_cents)} split {people} ways is {money(each)} each."
                )
        new.group_budget_cents = None


def _change_trip(
    text: str,
    asked: AssistantTopic | None,
    read: DescribedPreferences,
    new: StatedSettings,
    notes: list[str],
) -> None:
    minutes = read.max_commute_minutes
    more = MORE_MINUTES.search(text)
    if more and new.max_commute_minutes:
        step = int(next(g for g in more.groups() if g))
        minutes = new.max_commute_minutes + (-step if LESS.search(text) else step)
    elif minutes is None and (asked == "commute" or re.search(r"\bcommute\b", text, re.I)):
        said = re.search(r"(?<![\d,$])(\d{1,3})(?![\d,]|\s*(?:room|bed|dollars))", text)
        if said:
            minutes = int(said[1])
    if minutes is not None:
        rounded = max(5, min(120, minutes // 5 * 5))
        if rounded != minutes:
            notes.append(f"I’ll use {rounded} minutes.")
        new.max_commute_minutes = rounded
    if read.travel_mode:
        new.travel_mode = read.travel_mode
    if re.search(r"\b(?:bike|bicycle|cycl\w+|scooter)\b", text, re.I):
        notes.append("I can’t work out bike or scooter trips yet.")
    if asked in ("commute", "mode") and SKIP.search(text):
        new.max_commute_minutes = new.max_commute_minutes or DEFAULTS.max_commute_minutes
        new.travel_mode = new.travel_mode or DEFAULTS.travel_mode


def _change_campus(
    text: str,
    asked: AssistantTopic | None,
    read: DescribedPreferences,
    old: StatedSettings,
    new: StatedSettings,
    campuses: CampusProvider,
) -> list[Campus] | None:
    """Sets the campus if only one fits. Otherwise returns what the user has to choose from."""
    found = read.campuses
    if asked == "campus":
        found = found or campuses_mentioned(text, guess=True)
        # A city on its own could be any school there.
        if not found or (len(found) > 1 and is_town(text)):
            found = campuses.find(text)
    if len(found) == 1:
        if new.campus_id and new.campus_id != found[0].id and new.area == old.area:
            new.area = None  # an area near the last campus means nothing here
        new.campus_id = found[0].id
        return None
    if found and not any(c.id == new.campus_id for c in found):
        return found
    return [] if asked == "campus" and not new.campus_id and new == old else None


def _which_campus(choices: list[Campus]) -> str:
    if not choices:
        return "I couldn’t find that school. Try its full name, or the city it’s in."
    schools = {c.university_name.split(", ")[0] for c in choices}
    more = len(choices) > MOST_CHOICES
    if len(schools) == 1:
        text = f"{schools.pop()} has more than one campus. Which one is yours?"
    else:
        text = "Several schools fit that. Which one is yours?"
    return f"{text} If it’s not here, tell me the campus or city too." if more else text


def _missing(settings: StatedSettings) -> AssistantTopic | None:
    if settings.campus_id is None:
        return "campus"
    if settings.max_monthly_budget_cents is None and settings.group_budget_cents is None:
        return "budget"
    if settings.roommates is None:
        return "roommates"
    if settings.max_commute_minutes is None:
        return "commute"
    return "mode" if settings.travel_mode is None else None


def _next(
    settings: StatedSettings,
    campuses: CampusProvider,
    opening: str,
    *,
    asked: AssistantTopic | None = None,
    changed: bool = True,
    searched: bool = False,
) -> AssistantReply:
    """Asks for the next thing missing, or checks everything before the first search."""
    if searched:
        return _reply(settings, campuses, "Updating your results.", action="search")
    topic = _missing(settings)
    if topic is None:
        # The whole search is listed below this, so what was just heard isn't repeated.
        note = "" if opening.startswith("Got it") else opening
        reply = _reply(settings, campuses, f"{note} {_plan(settings)}".strip(), action="confirm")
        return reply.model_copy(update={"ask": "confirm", "options": OPTIONS["confirm"]})
    question = ASK[topic]
    if topic == "commute" and settings.travel_mode:
        question = f"How many minutes can the trip be {MODE_WORDS[settings.travel_mode]}?"
    if topic == asked and not changed and not opening:
        question = f"I didn’t get that. {question}"
    options = OPTIONS.get(topic, [])
    if topic == "commute" and settings.travel_mode:
        options = ["15 min", "30 min", "45 min"]
    reply = _reply(settings, campuses, f"{opening} {question}".strip(), action="ask")
    return reply.model_copy(update={"ask": topic, "options": options})


def _reply(
    settings: StatedSettings,
    campuses: CampusProvider,
    text: str,
    *,
    action: str = "none",
    sort: str | None = None,
    compare: int | None = None,
    options: list[str] | None = None,
) -> AssistantReply:
    campus = campuses.get(settings.campus_id) if settings.campus_id else None
    return AssistantReply.model_validate(
        {
            "settings": settings,
            "campus": campus,
            "reply": text,
            "summary": _summary(settings, campus) if action == "confirm" else [],
            "action": action,
            "sort": sort,
            "compare": compare,
            "options": options or [],
        }
    )


def _summary(s: StatedSettings, campus: Campus | None) -> list[str]:
    lines = []
    if campus:
        # The federal list names no campus, only the town.
        listed = campus.id.startswith("ipeds-") or campus.campus_name == campus.city
        place = "" if listed else f", {campus.campus_name}"
        lines.append(f"{campus.university_name}{place} in {campus.city}, {campus.state}")
    lines += _lines(s).values()
    return lines


def _lines(s: StatedSettings) -> dict[str, str]:
    """Each stated setting in words."""
    lines = {}
    if s.max_monthly_budget_cents:
        covers = {"rent_only": " for rent only", "with_utilities": " including utilities"}
        lines["budget"] = (
            f"{money(s.max_monthly_budget_cents)} a month for you"
            f"{covers.get(s.budget_basis or '', '')}"
        )
    if s.roommates is not None:
        lines["people"] = "No roommates"
        if s.roommates:
            sleeping = "bedrooms shared by two" if s.bedroom == "shared" else "a bedroom each"
            mates = "roommate" if s.roommates == 1 else "roommates"
            lines["people"] = f"{s.roommates} {mates}, {sleeping}"
    if s.max_commute_minutes or s.travel_mode:
        time = f"Up to {s.max_commute_minutes} min" if s.max_commute_minutes else "Travel"
        lines["trip"] = f"{time} {MODE_WORDS[s.travel_mode]}" if s.travel_mode else time
    if s.housing_type:
        lines["type"] = TYPE_WORDS[s.housing_type]
    if s.min_bedrooms:
        lines["bedrooms"] = f"At least {s.min_bedrooms} bedroom{'s'[: s.min_bedrooms > 1]}"
    if s.area:
        lines["area"] = f"Only in {s.area}"
    if s.move_in_date:
        lines["date"] = f"Move in by {s.move_in_date:%b} {s.move_in_date.day}, {s.move_in_date.year}"
    if s.priority in ("cost", "commute"):
        lines["priority"] = (
            "Lower cost matters more" if s.priority == "cost" else "A shorter trip matters more"
        )
    return lines


def _heard(old: StatedSettings, new: StatedSettings) -> str:
    """What just changed, in words."""
    before, after = _lines(old), _lines(new)
    changed = [line for key, line in after.items() if before.get(key) != line]
    if old.area and not new.area:
        changed.append("Any area")
    return f"Got it: {'; '.join(x[0].lower() + x[1:] for x in changed)}." if changed else ""


def _plan(s: StatedSettings) -> str:
    fields = s.model_dump(exclude={"campus_id", "group_budget_cents"}, exclude_none=True)
    prefs = PreferenceFields(**fields)
    if not prefs.roommates:
        return "Is this right? You can also add a move-in date or a neighborhood."
    rooms = bedrooms_needed(prefs)
    people = prefs.roommates + 1
    return (
        f"I’ll look for whole homes with {rooms} or more bedrooms, with costs split "
        f"{people} ways, and for single rooms at their full price. Is this right?"
    )


def _count_in(text: str) -> int | None:
    found = re.findall(r"\b(\d{1,2}|one|two|three|four|five|six|couple)\b", text.lower())
    counts = {int(x) if x.isdigit() else MORE_COUNTS[x] for x in found}
    # "The best one" isn't a number.
    if len(counts) > 1:
        counts.discard(1)
    return counts.pop() if len(counts) == 1 else None


def _cents(digits: str, thousands: str | None) -> int:
    return round(float(digits.replace(",", "")) * (1000 if thousands else 1)) * 100
