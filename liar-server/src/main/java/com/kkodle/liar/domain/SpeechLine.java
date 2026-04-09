package com.kkodle.liar.domain;

public record SpeechLine(
    String playerId,
    String displayName,
    String text,
    long sequence
) {}
