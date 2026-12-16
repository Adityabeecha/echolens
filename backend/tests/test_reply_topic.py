"""Regression tests for reply topic extraction preserving decimal versions & natural phrasing."""
from types import SimpleNamespace

from echolens.replies import _topic, draft_reply


def test_topic_preserves_decimal_versions_and_natural_case():
    finding = SimpleNamespace(
        summary="The v3.2 sync regression crashes the gallery after uploads. More details follow.",
        json={},
    )
    topic = _topic(finding, ["sync", "crash"])
    assert topic == "the v3.2 sync regression crashes the gallery after uploads"
    body = draft_reply(topic, "3.2.1", True)
    assert "The v3." not in body
    assert body.startswith("Thanks for reporting the gallery crash after uploads in v3.2.")
    assert "v3.2.1" in body


def test_topic_splits_sentence_ending_after_version_number():
    finding = SimpleNamespace(
        summary="Crash in v3.2.1. Investigate the logs.",
        json={},
    )
    topic = _topic(finding, ["crash"])
    assert topic == "Crash in v3.2.1"
    assert "Investigate" not in topic


def test_topic_preserves_three_part_version_numbers():
    finding = SimpleNamespace(
        summary="Crash on launch in v3.2.0 and v3.2.1 beta; fixed later",
        json={},
    )
    topic = _topic(finding, ["crash"])
    assert "v3.2.0" in topic
    assert "v3.2.1" in topic
    assert "fixed later" not in topic


def test_topic_preserves_decimal_percentages():
    finding = SimpleNamespace(
        summary="20.3% of reviews report upload failure. Follow up soon.",
        json={},
    )
    topic = _topic(finding, ["upload"])
    assert topic == "20.3% of reviews report upload failure"


def test_topic_handles_missing_short_and_long_summaries():
    assert _topic(SimpleNamespace(summary="", json={}), ["sync", "gallery"]) == "sync gallery"
    assert _topic(SimpleNamespace(summary=None, json={}), []) == "the issue you reported"
    assert _topic(SimpleNamespace(summary="v3.2.", json={}), ["sync"]) == "sync"
    long_summary = (
        "Background sync causes repeated gallery crashes on older Android devices "
        "when uploading more than twenty high-resolution photos at once."
    )
    trimmed = _topic(SimpleNamespace(summary=long_summary, json={}), ["sync"])
    assert len(trimmed) <= 60
    assert not trimmed.endswith(",")


def test_drafts_stop_at_the_first_sentence_and_never_append_internal_instructions():
    for mark in (".", "!", "?", "?!", "…"):
        text = f"Crash in v3.2.1{mark} Investigate the logs. Crash in v3.2.1."
        topic = _topic(SimpleNamespace(summary=text, json={}), [])
        assert topic == "Crash in v3.2.1"
        assert draft_reply(topic, None, False) == (
            "Thanks for reporting the crash in v3.2.1. "
            "Could you tell us which device you used and what you were doing when it happened?"
        )


def test_full_drafts_keep_verified_shipped_and_holding_states_distinct():
    video = "Opening large 4K videos crashes the viewer"
    assert draft_reply(video, None, True) == (
        "Thanks for reporting the crash when opening large 4K videos. "
        "We verified a fix in a recent update. Please update the app and reply here if this happens again."
    )
    assert draft_reply("Battery drain", "3.2.1", False) == (
        "Thanks for reporting the battery drain. We made a change in v3.2.1 that may help. "
        "Please update the app and reply here if this happens again."
    )
    assert draft_reply("Battery drain", "v3.2.1", True) == (
        "Thanks for reporting the battery drain. We verified a fix in v3.2.1. "
        "Please update the app and reply here if this happens again."
    )
    for topic in ("", "20.3% of reviews report upload failure", "the issue you reported",
                  "sync " * 300, "temporary internal investigation instructions"):
        assert draft_reply(topic, None, False) == (
            "Thanks for letting us know. Could you tell us your app version, "
            "which device you used and what you were doing when it happened?"
        )

def test_alternate_english_wording_preserves_verification_and_version_boundaries():
    for topic in ("", "Opening 4K videos crashes the viewer", "Crash in v3.2.1", "20.3% of reviews"):
        for version, verified in [(None, False), ("3.2.1", False), ("3.2.1", True), (None, True)]:
            variants = {draft_reply(topic, version, verified, tone=t) for t in ("concise", "warm", "formal")}
            assert len(variants) == 3
            for text in variants:
                assert 0 < len(text) <= 350 and "20.3%" not in text
                assert ("verified a fix" in text) is verified
                if version:
                    assert "v3.2.1" in text
                if not verified:
                    assert "latest update" not in text and "verified" not in text
                if not verified and not version:
                    assert "device" in text and "update" not in text
