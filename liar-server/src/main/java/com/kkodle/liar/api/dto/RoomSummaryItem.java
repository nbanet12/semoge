package com.kkodle.liar.api.dto;

import com.kkodle.liar.domain.GamePhase;

/** 로비에서 열린 방 목록용 */
public record RoomSummaryItem(
    String code,
    String roomName,
    GamePhase phase,
    int playerCount,
    int spectatorCount) {}
