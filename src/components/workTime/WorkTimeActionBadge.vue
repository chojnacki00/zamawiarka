<template>
  <div
    class="work-time-confirm-action"
    :class="action === 'start' ? 'is-start' : 'is-stop'"
    role="img"
    :aria-label="action === 'start' ? 'Potwierdzenie rozpoczęcia pracy' : 'Potwierdzenie zakończenia pracy'"
  >
    {{ action === 'start' ? 'START' : 'STOP' }}
  </div>
</template>

<script setup>
defineProps({
  action: {
    type: String,
    required: true,
    validator: value => value === 'start' || value === 'end'
  }
})
</script>

<style scoped>
.work-time-confirm-action {
  display: grid;
  width: clamp(112px, 38vw, 150px);
  max-width: 100%;
  aspect-ratio: 1;
  place-items: center;
  box-sizing: border-box;
  margin: 0 auto 15px;
  border: 7px solid currentColor;
  border-radius: 50%;
  background: #fff;
  box-shadow: 0 12px 28px rgba(15, 23, 42, .12);
  font-size: clamp(22px, 7vw, 30px);
  font-weight: 950;
  letter-spacing: .04em;
  line-height: 1;
}
.work-time-confirm-action.is-start { color: #16a34a; }
.work-time-confirm-action.is-stop { color: #dc2626; }
@media (max-width: 340px), (max-height: 560px) {
  .work-time-confirm-action { width: 104px; margin-bottom: 10px; border-width: 6px; }
}
</style>
