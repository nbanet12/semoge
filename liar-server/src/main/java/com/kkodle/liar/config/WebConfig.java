package com.kkodle.liar.config;

import java.util.Arrays;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.context.annotation.Configuration;
import org.springframework.web.servlet.config.annotation.CorsRegistry;
import org.springframework.web.servlet.config.annotation.WebMvcConfigurer;

@Configuration
public class WebConfig implements WebMvcConfigurer {

  /**
   * 쉼표로 구분한 허용 출처. 비우면 패턴 "*" (credentials 미사용).
   * 배포 시 예: https://semoge.com,https://www.semoge.com
   */
  @Value("${cors.allowed-origins:}")
  private String corsAllowedOrigins;

  @Override
  public void addCorsMappings(CorsRegistry registry) {
    var reg =
        registry
            .addMapping("/api/**")
            .allowedMethods("GET", "POST", "OPTIONS")
            .allowedHeaders("*")
            .maxAge(3600);

    String trimmed = corsAllowedOrigins == null ? "" : corsAllowedOrigins.trim();
    if (!trimmed.isEmpty()) {
      String[] patterns =
          Arrays.stream(trimmed.split(","))
              .map(String::trim)
              .filter(s -> !s.isEmpty())
              .toArray(String[]::new);
      reg.allowedOriginPatterns(patterns);
    } else {
      reg.allowedOriginPatterns("*");
    }
  }
}
