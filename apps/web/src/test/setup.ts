import { cleanup, configure } from '@testing-library/react';
import { afterEach } from 'vitest';

// These tests render the whole app; on a busy machine the default 1s wait for
// findBy* and waitFor is too short and tests fail for no real reason.
configure({ asyncUtilTimeout: 5000 });

afterEach(() => cleanup());
