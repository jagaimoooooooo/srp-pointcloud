//! Results as bytes. Instances of the WebAssembly module share no memory, so they send each other the results of their jobs.
pub trait Wire: Sized {
    fn put(&self, out: &mut Vec<u8>);
    fn get(from: &mut &[u8]) -> Self;
}
macro_rules! number {
    ($($t:ty as $w:ty),*) => { $(impl Wire for $t {
        fn put(&self, out: &mut Vec<u8>) {
            out.extend_from_slice(&(*self as $w).to_le_bytes());
        }
        fn get(from: &mut &[u8]) -> Self {
            let (a, b) = from.split_at(std::mem::size_of::<$w>());
            *from = b;
            <$w>::from_le_bytes(a.try_into().unwrap()) as $t
        }
    })* };
}
number!(u8 as u8, u16 as u16, u32 as u32, u64 as u64, usize as u64, i32 as i32, i64 as i64, f64 as f64);
impl Wire for bool {
    fn put(&self, out: &mut Vec<u8>) {
        out.push(*self as u8);
    }
    fn get(from: &mut &[u8]) -> Self {
        u8::get(from) != 0
    }
}
impl Wire for () {
    fn put(&self, _: &mut Vec<u8>) {}
    fn get(_: &mut &[u8]) -> Self {}
}
impl<T: Wire> Wire for Vec<T> {
    fn put(&self, out: &mut Vec<u8>) {
        self.len().put(out);
        self.iter().for_each(|v| v.put(out));
    }
    fn get(from: &mut &[u8]) -> Self {
        (0..usize::get(from)).map(|_| T::get(from)).collect()
    }
}
impl<T: Wire> Wire for Option<T> {
    fn put(&self, out: &mut Vec<u8>) {
        self.is_some().put(out);
        self.iter().for_each(|v| v.put(out));
    }
    fn get(from: &mut &[u8]) -> Self {
        bool::get(from).then(|| T::get(from))
    }
}
impl<T: Wire, const N: usize> Wire for [T; N] {
    fn put(&self, out: &mut Vec<u8>) {
        self.iter().for_each(|v| v.put(out));
    }
    fn get(from: &mut &[u8]) -> Self {
        std::array::from_fn(|_| T::get(from))
    }
}
macro_rules! tuple {
    ($($t:ident $i:tt),*) => { impl<$($t: Wire),*> Wire for ($($t,)*) {
        fn put(&self, out: &mut Vec<u8>) {
            $(self.$i.put(out);)*
        }
        fn get(from: &mut &[u8]) -> Self {
            ($($t::get(from),)*)
        }
    } };
}
tuple!(A 0, B 1);
tuple!(A 0, B 1, C 2);
/// For structs: all fields, in the order given
#[macro_export]
macro_rules! wire {
    ($t:ty { $($f:ident),* }) => { impl $crate::wire::Wire for $t {
        fn put(&self, out: &mut Vec<u8>) {
            $(self.$f.put(out);)*
        }
        fn get(from: &mut &[u8]) -> Self {
            Self { $($f: $crate::wire::Wire::get(from)),* }
        }
    } };
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn there_and_back() {
        let v = (vec![(1u32, 2.5f64), (u32::MAX, -0.0)], [7i64, i64::MIN], vec![vec![true], vec![]]);
        let mut b = vec![];
        v.put(&mut b);
        let mut rest = &b[..];
        assert_eq!(<(Vec<(u32, f64)>, [i64; 2], Vec<Vec<bool>>)>::get(&mut rest), v);
        assert!(rest.is_empty());
    }
}
