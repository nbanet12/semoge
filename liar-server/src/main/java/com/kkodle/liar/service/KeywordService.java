package com.kkodle.liar.service;

import com.fasterxml.jackson.core.type.TypeReference;
import com.fasterxml.jackson.databind.ObjectMapper;
import jakarta.annotation.PostConstruct;
import java.io.IOException;
import java.io.InputStream;
import java.util.ArrayList;
import java.util.Collections;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import org.springframework.stereotype.Service;

@Service
public class KeywordService {

  private final Map<String, List<String>> bySubject = new HashMap<>();

  @PostConstruct
  public void load() throws IOException {
    ObjectMapper om = new ObjectMapper();
    try (InputStream in = getClass().getResourceAsStream("/keywords.json")) {
      if (in == null) {
        throw new IllegalStateException("classpath:/keywords.json 없음");
      }
      Map<String, List<String>> raw =
          om.readValue(in, new TypeReference<Map<String, List<String>>>() {});
      bySubject.putAll(raw);
    }
  }

  public Set<String> subjects() {
    return bySubject.keySet();
  }

  public List<String> subjectsSorted() {
    ArrayList<String> list = new ArrayList<>(bySubject.keySet());
    Collections.sort(list);
    return list;
  }

  public List<String> keywordsFor(String subject) {
    return bySubject.getOrDefault(subject, List.of());
  }

  public void requireSubject(String subject) {
    if (subject == null || subject.isBlank() || !bySubject.containsKey(subject.trim())) {
      throw new IllegalArgumentException("invalid_subject");
    }
  }
}
