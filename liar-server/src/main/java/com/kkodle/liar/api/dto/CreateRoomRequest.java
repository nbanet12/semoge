package com.kkodle.liar.api.dto;

/**
 * @param roomName 방 제목. 생략·빈 문자열이면 서버 기본값 사용.
 */
public record CreateRoomRequest(String displayName, String playerId, String roomName) {}
