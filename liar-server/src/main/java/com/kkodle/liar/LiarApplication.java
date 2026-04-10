package com.kkodle.liar;

import org.springframework.boot.SpringApplication;
import org.springframework.boot.autoconfigure.SpringBootApplication;
import org.springframework.scheduling.annotation.EnableScheduling;

@SpringBootApplication
@EnableScheduling
public class LiarApplication {

  public static void main(String[] args) {
    SpringApplication.run(LiarApplication.class, args);
  }
}
