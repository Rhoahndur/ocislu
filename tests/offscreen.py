"""Replay the commands from render.mjs in a private ANGLE ES3 pbuffer.

Optional CLI integration check on macOS. Pass a local ANGLE library directory
with the SwiftShader backend. No window system or browser session is used.
"""
import json
from ctypes import (
    CDLL, POINTER, byref, c_char_p, c_float, c_int, c_ssize_t, c_uint,
    c_void_p, create_string_buffer
)
from pathlib import Path
import sys

WIDTH, HEIGHT = 1024, 768


def attributes(ctype, *pairs):
    return (ctype * (len(pairs)+1))(*pairs, 0x3038)  # EGL_NONE


def initialize(directory):
    egl = CDLL(str(directory/'libEGL.dylib'))
    gl = CDLL(str(directory/'libGLESv2.dylib'))
    egl.eglGetPlatformDisplay.restype = c_void_p
    egl.eglGetPlatformDisplay.argtypes = [c_uint, c_void_p, POINTER(c_ssize_t)]
    # EGL_PLATFORM_ANGLE, Vulkan, SwiftShader
    display = c_void_p(egl.eglGetPlatformDisplay(
        0x3202, None, attributes(c_ssize_t, 0x3203, 0x3450, 0x3209, 0x3487)))
    if not egl.eglInitialize(display, None, None):
        raise RuntimeError('Cannot initialize the ANGLE SwiftShader backend')
    config, count = c_void_p(), c_int()
    rgba8 = (0x3024, 8, 0x3023, 8, 0x3022, 8, 0x3021, 8)
    options = attributes(c_int, 0x3033, 1, 0x3040, 0x40, *rgba8, 0x3025, 24)
    if not egl.eglChooseConfig(display, options, byref(config), 1, byref(count)) or not count.value:
        raise RuntimeError('Expected a 24-bit depth ES3 configuration')
    egl.eglCreateContext.restype = egl.eglCreatePbufferSurface.restype = c_void_p
    context = c_void_p(egl.eglCreateContext(display, config, None, attributes(c_int, 0x3098, 3)))
    dims = attributes(c_int, 0x3057, WIDTH, 0x3056, HEIGHT)
    surface = c_void_p(egl.eglCreatePbufferSurface(display, config, dims))
    if not context or not surface or not egl.eglMakeCurrent(display, surface, surface, context):
        raise RuntimeError('Cannot bind the offscreen render target')
    gl.glGetString.restype = c_char_p
    print(gl.glGetString(0x1F01).decode())
    return gl


def pixels(gl):
    frame = create_string_buffer(WIDTH*HEIGHT*4)
    gl.glReadPixels(0, 0, WIDTH, HEIGHT, 6408, 5121, frame)
    return frame.raw


def replay(gl, trace):
    handles = {None: 0}
    expected = next(call[-1] for call in trace if call[0] == 'drawArraysInstanced')
    for op, *args in trace:
        if op == 'snapshot':
            full = pixels(gl)
            continue
        if op == 'baseline':
            fresh = pixels(gl)
            continue
        if op == 'compare':
            incremental = pixels(gl)
            assert fresh == incremental, 'Stale pixels after incremental rendering'
            # The default buffer can round color channels slightly differently.
            changes = sum(a != b for a, b in zip(full, incremental))
            assert changes < len(full)*.001, 'Cached frame diverges from primary render'
            print('Incremental and fresh cached frames match')
            continue
        if op in ('createBuffer', 'createVertexArray', 'createFramebuffer', 'createRenderbuffer'):
            value = c_uint()
            getattr(gl, 'glGen'+op[6:]+'s')(1, byref(value))
            handles[args[0]] = value.value
            continue
        func = getattr(gl, 'gl'+op[0].upper()+op[1:])
        if op.startswith('create'):
            handles[args[0]] = func(*args[1:])
            continue
        if op == 'shaderSource':
            text = c_char_p(args[1].encode())
            args = [handles[args[0]], 1, byref(text), None]
        if op in ('compileShader', 'linkProgram', 'useProgram', 'deleteShader', 'bindVertexArray'):
            args[0] = handles[args[0]]
        if op == 'attachShader':
            args = [handles[n] for n in args]
        if op in ('bindBuffer', 'bindFramebuffer', 'bindRenderbuffer'):
            args[1] = handles[args[1]]
        if op == 'framebufferRenderbuffer':
            args[3] = handles[args[3]]
        if op == 'useProgram':
            program = args[0]
        if op.startswith('uniform'):
            args[0] = gl.glGetUniformLocation(program, args[0].encode())
            if op.endswith('fv'):
                vector = (c_float * len(args[1]))(*args[1])
                args = [args[0], len(vector)//int(op[7]), vector]
            elif op.endswith('f'):
                args = [args[0]] + [c_float(n) for n in args[1:]]
        if op == 'bufferData':
            if isinstance(args[1], int):
                args = [args[0], c_ssize_t(args[1]), None, args[2]]
            else:
                data = Path(args[1]).read_bytes()
                args = [args[0], c_ssize_t(len(data)), c_char_p(data), args[2]]
        if op == 'bufferSubData':
            data = Path(args[2]).read_bytes()
            args = [args[0], c_ssize_t(args[1]), c_ssize_t(len(data)), c_char_p(data)]
        if op.startswith('vertexAttrib') and op.endswith('Pointer'):
            args[-1] = c_void_p(args[-1])
        if op == 'readPixels':
            pixel = create_string_buffer(4)
            args[-1] = pixel
        func(*args)
        if op == 'readPixels':
            picked = int.from_bytes(pixel.raw[:3], 'little')
            assert picked == expected, (picked, expected)
            print('Picked the expected segment', picked)
        if op in ('compileShader', 'linkProgram'):
            log = create_string_buffer(4096)
            read_log = gl.glGetShaderInfoLog if op == 'compileShader' else gl.glGetProgramInfoLog
            read_log(args[0], 4096, None, log)
            if log.value:
                print(log.value.decode())
        error = gl.glGetError()
        if error:
            raise RuntimeError((op, hex(error)))


if __name__ == '__main__':
    if len(sys.argv) != 2:
        sys.exit('Pass the path to the ANGLE library directory')
    replay(initialize(Path(sys.argv[1]).resolve()), json.loads(Path('build/graphics.json').read_text()))
