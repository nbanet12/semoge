package com.kkodle.liar.domain;

public record SeatPlayer(
    String playerId,
    String displayName,
    int joinOrder,
    boolean host
) {}
