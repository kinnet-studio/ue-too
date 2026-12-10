import {
    type Boundaries,
    convertFromCanvas2ViewPort,
    convertFromViewport2World,
    convertFromWindow2Canvas,
    getScrollBar,
} from '@ue-too/board';
import { useCallback, useMemo, useRef, useSyncExternalStore } from 'react';

import { usePixiCanvas } from '../../contexts';
import { useAllBoardCameraState } from '../../hooks/pixi/camera';

export const useCanvasSize = () => {
    const { result } = usePixiCanvas();
    const cachedSizeRef = useRef<{ width: number; height: number }>({
        width: 0,
        height: 0,
    });

    return useSyncExternalStore(
        cb => {
            if (
                result.initialized == false ||
                result.success == false ||
                result.components.app.renderer == null
            ) {
                return () => { };
            }
            result.components.app.renderer.on('resize', cb);
            return () => {
                if (result.components.app.renderer == null) {
                    return;
                }
                result.components.app.renderer.off('resize', cb);
            };
        },
        () => {
            if (
                result.initialized == false ||
                result.success == false ||
                result.components.app.renderer == null
            ) {
                if (
                    cachedSizeRef.current.width === 0 &&
                    cachedSizeRef.current.height === 0
                ) {
                    return cachedSizeRef.current;
                }
                cachedSizeRef.current = { width: 0, height: 0 };
                return cachedSizeRef.current;
            }

            const currentSize = {
                width: result.components.app.renderer.width,
                height: result.components.app.renderer.height,
            };
            if (
                currentSize.width === cachedSizeRef.current.width &&
                currentSize.height === cachedSizeRef.current.height
            ) {
                return cachedSizeRef.current;
            }
            cachedSizeRef.current = currentSize;
            return currentSize;
        }
    );
};

/** A primitive that changes exactly when the boundaries' limits do. */
const boundariesKey = (boundaries: Boundaries | undefined): string =>
    `${boundaries?.min?.x},${boundaries?.min?.y},${boundaries?.max?.x},${boundaries?.max?.y}`;

/**
 * The camera's position boundaries as a key that changes whenever they do.
 * The camera's 'boundaries' event also reaches 'all', but
 * {@link useAllBoardCameraState} snapshots only position, zoom and rotation,
 * so it doesn't re-render on a boundaries change.
 */
const useCameraBoundariesKey = (): string => {
    const { result } = usePixiCanvas();

    return useSyncExternalStore(
        cb => {
            if (
                result.initialized == false ||
                result.success == false ||
                result.components.camera == null
            ) {
                return () => {};
            }
            return result.components.camera.on('boundaries', cb);
        },
        () => {
            if (
                result.initialized == false ||
                result.success == false ||
                result.components.camera == null
            ) {
                return boundariesKey(undefined);
            }
            return boundariesKey(result.components.camera.boundaries);
        }
    );
};

export const useViewportScrollBar = () => {
    const { result } = usePixiCanvas();

    const cameraState = useAllBoardCameraState();
    // A resize changes the camera's viewport size without a camera event; the
    // camera's own resize listener (registered at init) runs before this one.
    const canvasSize = useCanvasSize();
    // The thumbs are sized and placed relative to the boundaries, which can
    // change (e.g. a canvas that grows its pan area) without a pan or zoom.
    const boundaries = useCameraBoundariesKey();

    const res = useMemo(() => {
        if (
            result.initialized == false ||
            result.success == false ||
            result.components.camera == null
        ) {
            return {
                horizontalLength: undefined,
                verticalLength: undefined,
                horizontal: undefined,
                vertical: undefined,
            };
        }
        return getScrollBar(result.components.camera);
    }, [result, cameraState, canvasSize, boundaries]);

    return res;
};

export const useCoordinateConversion = () => {
    const { result } = usePixiCanvas();
    return useCallback(
        (event: PointerEvent) => {
            event.preventDefault();
            const point = { x: event.clientX, y: event.clientY };
            if (
                result.initialized == false ||
                result.success == false ||
                result.components.camera == null
            ) {
                return { x: 0, y: 0 };
            }

            const canvasPoint = convertFromWindow2Canvas(
                point,
                result.components.canvasProxy
            );
            const viewportPoint = convertFromCanvas2ViewPort(
                canvasPoint,
                {
                    x: result.components.canvasProxy.width / 2,
                    y: result.components.canvasProxy.height / 2,
                },
                false
            );
            const worldPoint = convertFromViewport2World(
                viewportPoint,
                result.components.camera.position,
                result.components.camera.zoomLevel,
                result.components.camera.rotation,
                false
            );

            return worldPoint;
        },
        [result]
    );
};
