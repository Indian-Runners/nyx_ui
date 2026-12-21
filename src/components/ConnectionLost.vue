<template>
  <!--
    The modal shown while the API cannot be reached. It has no close button, cannot be
    dismissed by clicking the backdrop or pressing Escape, and disappears by itself: the
    watcher of `App.vue` sets `visible` back to false once `/config` answers again.
  -->
  <el-dialog
    :model-value="visible"
    :show-close="false"
    :close-on-click-modal="false"
    :close-on-press-escape="false"
    :close-on-hash-change="false"
    :append-to-body="true"
    width="440px"
    align-center
    class="connection-lost"
  >
    <template #header>
      <div class="connection-lost__title">
        <el-icon class="connection-lost__icon"><component :is="$icons.WarningFilled" /></el-icon>
        <span>{{ $t('connection.title') }}</span>
      </div>
    </template>
    <p class="connection-lost__message">{{ $t('connection.message') }}</p>
    <p class="connection-lost__state">
      <el-icon class="is-loading"><component :is="$icons.Loading" /></el-icon>
      <span v-if="attempts > 0">{{ $t('connection.attempts', { n: attempts }) }}</span>
      <span v-else>{{ $t('connection.retrying') }}</span>
    </p>
  </el-dialog>
</template>

<script>
export default {
  name: 'ConnectionLost',
  props: {
    visible: { type: Boolean, default: false },
    attempts: { type: Number, default: 0 },
  },
}
</script>

<style scoped>
.connection-lost__title {
  display: flex;
  align-items: center;
  gap: 8px;
  font-weight: 600;
}
.connection-lost__icon {
  color: var(--el-color-warning);
}
.connection-lost__message {
  margin: 0 0 12px;
  text-align: left;
  line-height: 1.5;
}
.connection-lost__state {
  display: flex;
  align-items: center;
  gap: 8px;
  margin: 0;
  color: var(--el-text-color-secondary);
}
</style>
