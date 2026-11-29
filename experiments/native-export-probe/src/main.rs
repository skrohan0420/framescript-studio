use std::env;
use std::io::Write;
use std::process::{Command, Stdio};
use std::sync::mpsc;
use std::time::Instant;

const WIDTH: u32 = 3840;
const HEIGHT: u32 = 2160;

fn main() -> Result<(), Box<dyn std::error::Error>> {
    let mut args = env::args().skip(1);
    let ffmpeg = args
        .next()
        .ok_or("Usage: native-export-probe FFMPEG OUTPUT FRAMES")?;
    let output = args.next().ok_or("Missing output path")?;
    let frames: u32 = args.next().ok_or("Missing frame count")?.parse()?;
    if frames == 0 || frames > 36_000 {
        return Err("Frame count must be between 1 and 36000".into());
    }

    let total_start = Instant::now();
    let instance = wgpu::Instance::new(&wgpu::InstanceDescriptor {
        backends: wgpu::Backends::DX12,
        ..Default::default()
    });
    let adapter = pollster::block_on(instance.request_adapter(&wgpu::RequestAdapterOptions {
        power_preference: wgpu::PowerPreference::HighPerformance,
        compatible_surface: None,
        force_fallback_adapter: false,
    }))
    .ok_or("No DX12 GPU adapter available")?;
    let adapter_info = adapter.get_info();
    let (device, queue) = pollster::block_on(adapter.request_device(
        &wgpu::DeviceDescriptor {
            label: Some("FrameScript native export probe"),
            required_features: wgpu::Features::empty(),
            required_limits: wgpu::Limits::default(),
            memory_hints: wgpu::MemoryHints::Performance,
        },
        None,
    ))?;
    let texture = device.create_texture(&wgpu::TextureDescriptor {
        label: Some("4K offscreen frame"),
        size: wgpu::Extent3d {
            width: WIDTH,
            height: HEIGHT,
            depth_or_array_layers: 1,
        },
        mip_level_count: 1,
        sample_count: 1,
        dimension: wgpu::TextureDimension::D2,
        format: wgpu::TextureFormat::Rgba8Unorm,
        usage: wgpu::TextureUsages::RENDER_ATTACHMENT | wgpu::TextureUsages::COPY_SRC,
        view_formats: &[],
    });
    let view = texture.create_view(&wgpu::TextureViewDescriptor::default());
    let bytes_per_row = WIDTH * 4;
    assert_eq!(bytes_per_row % wgpu::COPY_BYTES_PER_ROW_ALIGNMENT, 0);
    let buffer = device.create_buffer(&wgpu::BufferDescriptor {
        label: Some("CPU readback frame"),
        size: (bytes_per_row * HEIGHT) as u64,
        usage: wgpu::BufferUsages::COPY_DST | wgpu::BufferUsages::MAP_READ,
        mapped_at_creation: false,
    });
    let startup_ms = total_start.elapsed().as_secs_f64() * 1000.0;

    // Match server/export.ts: raw RGBA input and the project's QSV quality-20 MP4 settings.
    let mut child = Command::new(&ffmpeg)
        .args([
            "-v",
            "error",
            "-y",
            "-f",
            "rawvideo",
            "-pixel_format",
            "rgba",
            "-video_size",
            "3840x2160",
            "-framerate",
            "60",
            "-i",
            "pipe:0",
            "-an",
            "-c:v",
            "h264_qsv",
            "-preset",
            "veryfast",
            "-global_quality",
            "20",
            "-look_ahead",
            "0",
            "-pix_fmt",
            "nv12",
            "-movflags",
            "+faststart",
            &output,
        ])
        .stdin(Stdio::piped())
        .stderr(Stdio::piped())
        .spawn()?;
    let mut input = child.stdin.take().ok_or("FFmpeg stdin unavailable")?;
    let mut draw_read_ms = 0.0;
    let mut write_ms = 0.0;

    for frame in 0..frames {
        let draw_start = Instant::now();
        // Exact integer RGB values are shared with the browser fixture.
        let red = ((frame * 3) % 256) as u8;
        let green = ((frame * 5 + 17) % 256) as u8;
        let blue = ((frame * 7 + 41) % 256) as u8;
        let mut commands =
            device.create_command_encoder(&wgpu::CommandEncoderDescriptor { label: None });
        {
            let _pass = commands.begin_render_pass(&wgpu::RenderPassDescriptor {
                label: Some("Color frame"),
                color_attachments: &[Some(wgpu::RenderPassColorAttachment {
                    view: &view,
                    resolve_target: None,
                    ops: wgpu::Operations {
                        load: wgpu::LoadOp::Clear(wgpu::Color {
                            r: red as f64 / 255.0,
                            g: green as f64 / 255.0,
                            b: blue as f64 / 255.0,
                            a: 1.0,
                        }),
                        store: wgpu::StoreOp::Store,
                    },
                })],
                depth_stencil_attachment: None,
                timestamp_writes: None,
                occlusion_query_set: None,
            });
        }
        commands.copy_texture_to_buffer(
            wgpu::TexelCopyTextureInfo {
                texture: &texture,
                mip_level: 0,
                origin: wgpu::Origin3d::ZERO,
                aspect: wgpu::TextureAspect::All,
            },
            wgpu::TexelCopyBufferInfo {
                buffer: &buffer,
                layout: wgpu::TexelCopyBufferLayout {
                    offset: 0,
                    bytes_per_row: Some(bytes_per_row),
                    rows_per_image: Some(HEIGHT),
                },
            },
            wgpu::Extent3d {
                width: WIDTH,
                height: HEIGHT,
                depth_or_array_layers: 1,
            },
        );
        queue.submit(Some(commands.finish()));
        let slice = buffer.slice(..);
        let (sender, receiver) = mpsc::channel();
        slice.map_async(wgpu::MapMode::Read, move |result| {
            let _ = sender.send(result);
        });
        device.poll(wgpu::Maintain::Wait);
        receiver.recv()??;
        let mapped = slice.get_mapped_range();
        draw_read_ms += draw_start.elapsed().as_secs_f64() * 1000.0;
        let write_start = Instant::now();
        input.write_all(&mapped)?;
        write_ms += write_start.elapsed().as_secs_f64() * 1000.0;
        drop(mapped);
        buffer.unmap();
    }
    drop(input);
    let result = child.wait_with_output()?;
    if !result.status.success() {
        return Err(format!("FFmpeg failed: {}", String::from_utf8_lossy(&result.stderr)).into());
    }
    println!(
        "{{\"backend\":\"wgpu\",\"adapter\":{:?},\"frames\":{},\"startupMs\":{:.3},\"drawReadMs\":{:.3},\"writeMs\":{:.3},\"wallMs\":{:.3}}}",
        adapter_info.name,
        frames,
        startup_ms,
        draw_read_ms,
        write_ms,
        total_start.elapsed().as_secs_f64() * 1000.0,
    );
    Ok(())
}
