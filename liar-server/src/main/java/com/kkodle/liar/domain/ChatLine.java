package com.kkodle.liar.domain;

public record ChatLine(
    String playerId,
    String displayName,
    String text,
    long atEpochMs
) {}
