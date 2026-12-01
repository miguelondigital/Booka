<script setup lang="ts">
import { RouterLink } from 'vue-router'
</script>

<template>
  <div class="page page--narrow landing">
    <section class="landing__hero" aria-labelledby="landing-heading">
      <!-- A bookmark: Booka keeps your place, and the discussion stops there. -->
      <span class="landing__ribbon" aria-hidden="true"></span>
      <p class="eyebrow">Spoiler-safe book clubs</p>
      <h1 id="landing-heading" class="landing__title">Talk about the book without spoiling it</h1>
      <p class="page-lede landing__pitch">
        Booka is book club discussion that follows your progress: you only see what the club has
        said up to the point you've read.
      </p>
      <div class="landing__actions">
        <RouterLink :to="{ name: 'signup' }" class="btn btn-primary">Create an account</RouterLink>
        <RouterLink :to="{ name: 'login' }" class="btn btn-ghost">Sign in</RouterLink>
      </div>
    </section>

    <ul class="list-plain landing__points">
      <li class="landing__point">
        <h2 class="landing__point-title">Discussion unlocks as you read</h2>
        <p>Mark your checkpoint and threads up to that point open up. Nothing past it, ever.</p>
      </li>
      <li class="landing__point">
        <h2 class="landing__point-title">See where everyone is</h2>
        <p>Follow each member's progress and whether the club is on track to finish on time.</p>
      </li>
      <li class="landing__point">
        <h2 class="landing__point-title">Plan what's next</h2>
        <p>Suggest and vote on the next book, and schedule meetings in one place.</p>
      </li>
    </ul>
  </div>
</template>

<style scoped>
.landing {
  display: grid;
  gap: 3.5rem;
  padding-top: 0;
}

.landing__hero {
  display: grid;
  justify-items: start;
  gap: 1rem;
}

.landing__ribbon {
  /* Hangs from the header's bottom edge, like a bookmark from the top of a page. */
  display: block;
  width: 18px;
  height: 84px;
  margin-bottom: 0.75rem;
  background: var(--mocha);
  clip-path: polygon(0 0, 100% 0, 100% 100%, 50% 78%, 0 100%);
}

.landing__title {
  max-width: 14ch;
  font-size: clamp(2.6rem, 8vw, 4rem);
  font-weight: 400;
  line-height: 1.02;
  letter-spacing: -0.015em;
}

.landing__pitch {
  font-size: 1.15rem;
  max-width: 40ch;
}

.landing__actions {
  display: flex;
  flex-wrap: wrap;
  gap: 0.6rem;
  margin-top: 0.75rem;
}

.landing__points {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(min(100%, 200px), 1fr));
  gap: 1.5rem 2rem;
  padding-top: 1.75rem;
  border-top: 1px solid var(--line-strong);
}

.landing__point {
  display: grid;
  align-content: start;
  gap: 0.4rem;
  color: var(--ink-2);
  font-size: 0.975rem;
}

.landing__point-title {
  font-size: 1.35rem;
  color: var(--ink);
}
</style>
